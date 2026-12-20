package storage

import (
	"context"
	"fmt"
	"io"
	"mime/multipart"
	"os"
	"path/filepath"

	"sync"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	types "github.com/aws/aws-sdk-go-v2/service/s3/types"
	"github.com/google/uuid"
)

var (
	s3ClientOnce sync.Once
	s3ClientInst *S3Client
	s3ClientErr  error
)

type S3Client struct {
	client    *s3.Client
	presign   *s3.PresignClient
	bucket    string
	publicURL string
}

const publicAssetCacheControl = "public, max-age=31536000, immutable"

func PublicAssetCacheControl() string {
	return publicAssetCacheControl
}

func NewS3Client() (*S3Client, error) {
	s3ClientOnce.Do(func() {
		bucket := os.Getenv("AWS_BUCKET")
		publicURL := os.Getenv("R2_PUBLIC_URL")

		cfg, err := config.LoadDefaultConfig(context.TODO(),
			config.WithRegion("auto"),
			config.WithCredentialsProvider(credentials.NewStaticCredentialsProvider(
				os.Getenv("AWS_ACCESS_KEY_ID"),
				os.Getenv("AWS_SECRET_ACCESS_KEY"),
				"",
			)),
		)
		if err != nil {
			s3ClientErr = fmt.Errorf("unable to load SDK config, %v", err)
			return
		}

		client := s3.NewFromConfig(cfg, func(o *s3.Options) {
			o.BaseEndpoint = aws.String(os.Getenv("R2_ENDPOINT"))
		})

		s3ClientInst = &S3Client{
			client:    client,
			presign:   s3.NewPresignClient(client),
			bucket:    bucket,
			publicURL: publicURL,
		}
	})

	return s3ClientInst, s3ClientErr
}

func (s *S3Client) UploadFile(ctx context.Context, file *multipart.FileHeader, folder string) (string, error) {
	f, err := file.Open()
	if err != nil {
		return "", err
	}
	defer f.Close()

	fileExt := filepath.Ext(file.Filename)
	newFileName := fmt.Sprintf("%s/%s%s", folder, uuid.New().String(), fileExt)

	_, err = s.client.PutObject(ctx, &s3.PutObjectInput{
		Bucket:       aws.String(s.bucket),
		Key:          aws.String(newFileName),
		Body:         f,
		ContentType:  aws.String(file.Header.Get("Content-Type")),
		CacheControl: aws.String(publicAssetCacheControl),
	})

	if err != nil {
		return "", fmt.Errorf("failed to upload to R2, %v", err)
	}

	// 3. Kembalikan URL menggunakan Custom Domain CDN
	return fmt.Sprintf("%s/%s", s.publicURL, newFileName), nil
}

func (s *S3Client) UploadReader(ctx context.Context, body io.Reader, objectKey string, contentType string) (string, error) {
	_, err := s.client.PutObject(ctx, &s3.PutObjectInput{
		Bucket:       aws.String(s.bucket),
		Key:          aws.String(objectKey),
		Body:         body,
		ContentType:  aws.String(contentType),
		CacheControl: aws.String(publicAssetCacheControl),
	})
	if err != nil {
		return "", fmt.Errorf("failed to upload to R2, %v", err)
	}

	return fmt.Sprintf("%s/%s", s.publicURL, objectKey), nil
}

func (s *S3Client) UploadBulk(ctx context.Context, files []*multipart.FileHeader, folder string) ([]string, error) {
	var wg sync.WaitGroup
	results := make(chan string, len(files))
	errors := make(chan error, len(files))

	for _, file := range files {
		wg.Add(1)
		go func(f *multipart.FileHeader) {
			defer wg.Done()
			url, err := s.UploadFile(ctx, f, folder)
			if err != nil {
				errors <- err
				return
			}
			results <- url
		}(file)
	}

	go func() {
		wg.Wait()
		close(results)
		close(errors)
	}()

	var urls []string
	for url := range results {
		urls = append(urls, url)
	}

	if len(errors) > 0 {
		return urls, <-errors
	}

	return urls, nil
}

func (s *S3Client) PublicURLForKey(objectKey string) string {
	return fmt.Sprintf("%s/%s", s.publicURL, objectKey)
}

func (s *S3Client) CreateMultipartUpload(ctx context.Context, objectKey string, contentType string) (string, error) {
	result, err := s.client.CreateMultipartUpload(ctx, &s3.CreateMultipartUploadInput{
		Bucket:       aws.String(s.bucket),
		Key:          aws.String(objectKey),
		ContentType:  aws.String(contentType),
		CacheControl: aws.String(publicAssetCacheControl),
	})
	if err != nil {
		return "", fmt.Errorf("failed to create multipart upload, %v", err)
	}
	return aws.ToString(result.UploadId), nil
}

func (s *S3Client) PresignPutObject(ctx context.Context, objectKey string, contentType string) (string, error) {
	result, err := s.presign.PresignPutObject(ctx, &s3.PutObjectInput{
		Bucket:       aws.String(s.bucket),
		Key:          aws.String(objectKey),
		ContentType:  aws.String(contentType),
		CacheControl: aws.String(publicAssetCacheControl),
	})
	if err != nil {
		return "", fmt.Errorf("failed to presign put object, %v", err)
	}
	return result.URL, nil
}

func (s *S3Client) PresignUploadPart(ctx context.Context, objectKey string, uploadID string, partNumber int32) (string, error) {
	result, err := s.presign.PresignUploadPart(ctx, &s3.UploadPartInput{
		Bucket:     aws.String(s.bucket),
		Key:        aws.String(objectKey),
		UploadId:   aws.String(uploadID),
		PartNumber: aws.Int32(partNumber),
	})
	if err != nil {
		return "", fmt.Errorf("failed to presign upload part, %v", err)
	}
	return result.URL, nil
}

func (s *S3Client) CompleteMultipartUpload(ctx context.Context, objectKey string, uploadID string, parts []types.CompletedPart) error {
	_, err := s.client.CompleteMultipartUpload(ctx, &s3.CompleteMultipartUploadInput{
		Bucket:   aws.String(s.bucket),
		Key:      aws.String(objectKey),
		UploadId: aws.String(uploadID),
		MultipartUpload: &types.CompletedMultipartUpload{
			Parts: parts,
		},
	})
	if err != nil {
		return fmt.Errorf("failed to complete multipart upload, %v", err)
	}
	return nil
}

func (s *S3Client) AbortMultipartUpload(ctx context.Context, objectKey string, uploadID string) error {
	_, err := s.client.AbortMultipartUpload(ctx, &s3.AbortMultipartUploadInput{
		Bucket:   aws.String(s.bucket),
		Key:      aws.String(objectKey),
		UploadId: aws.String(uploadID),
	})
	if err != nil {
		return fmt.Errorf("failed to abort multipart upload, %v", err)
	}
	return nil
}

// PrivateBucket = bucket R2 privat (tidak dilayani CDN publik) untuk dokumen
// sensitif, mis. bukti transfer pencairan. Override lewat PRIVATE_BUCKET.
func PrivateBucket() string {
	if b := os.Getenv("PRIVATE_BUCKET"); b != "" {
		return b
	}
	return "bookinaja-backup"
}

// UploadPrivate menyimpan file ke bucket privat dan mengembalikan object key
// (bukan URL: file hanya bisa dibuka lewat PresignGet).
func (s *S3Client) UploadPrivate(ctx context.Context, file *multipart.FileHeader, folder string) (string, error) {
	f, err := file.Open()
	if err != nil {
		return "", err
	}
	defer f.Close()
	key := fmt.Sprintf("%s/%s%s", folder, uuid.New().String(), filepath.Ext(file.Filename))
	if _, err := s.client.PutObject(ctx, &s3.PutObjectInput{
		Bucket:       aws.String(PrivateBucket()),
		Key:          aws.String(key),
		Body:         f,
		ContentType:  aws.String(file.Header.Get("Content-Type")),
		CacheControl: aws.String("private, no-store"),
	}); err != nil {
		return "", fmt.Errorf("failed to upload to R2, %v", err)
	}
	return key, nil
}

// PresignGet = link sementara untuk membuka object di bucket privat.
func (s *S3Client) PresignGet(ctx context.Context, key string, ttl time.Duration) (string, error) {
	req, err := s.presign.PresignGetObject(ctx, &s3.GetObjectInput{
		Bucket: aws.String(PrivateBucket()),
		Key:    aws.String(key),
	}, s3.WithPresignExpires(ttl))
	if err != nil {
		return "", err
	}
	return req.URL, nil
}
