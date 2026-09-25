package whatsapp

import (
	"context"
	"log"
	"time"
)

// BroadcastSender = worker latar belakang yang mengirim kampanye broadcast antrean
// secara bertahap (rate-limit sederhana), aman untuk satu instance. Meta membatasi
// throughput per nomor; kita kirim per batch dengan jeda antar-pesan.
type BroadcastSender struct {
	repo *Repository
	svc  *Service

	interval    time.Duration // jeda antar tick
	batchSize   int           // penerima per tick
	perMsgDelay time.Duration // jeda antar pesan dalam batch

	stop chan struct{}
}

// NewBroadcastSender membuat worker dengan default konservatif.
func NewBroadcastSender(repo *Repository, svc *Service) *BroadcastSender {
	return &BroadcastSender{
		repo:        repo,
		svc:         svc,
		interval:    5 * time.Second,
		batchSize:   25,
		perMsgDelay: 250 * time.Millisecond,
		stop:        make(chan struct{}),
	}
}

// Start menjalankan loop worker di goroutine.
func (w *BroadcastSender) Start() {
	go func() {
		t := time.NewTicker(w.interval)
		defer t.Stop()
		for {
			select {
			case <-w.stop:
				return
			case <-t.C:
				w.tick()
			}
		}
	}()
	log.Printf("[whatsapp] broadcast sender aktif (batch=%d, interval=%s)", w.batchSize, w.interval)
}

// Stop menghentikan worker.
func (w *BroadcastSender) Stop() { close(w.stop) }

// tick memproses satu batch dari satu kampanye yang sedang berjalan.
func (w *BroadcastSender) tick() {
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	b, err := w.repo.nextRunnableBroadcast(ctx)
	if err != nil {
		log.Printf("[whatsapp] broadcast: gagal ambil kampanye: %v", err)
		return
	}
	if b == nil {
		return // tak ada pekerjaan
	}

	recs, err := w.repo.queuedRecipients(ctx, b.ID, w.batchSize)
	if err != nil {
		log.Printf("[whatsapp] broadcast %s: gagal ambil penerima: %v", b.ID, err)
		return
	}
	if len(recs) == 0 {
		_ = w.repo.finalizeIfDone(ctx, b.ID)
		return
	}

	components := bodyComponents(b.Params)
	for i := range recs {
		// Hormati pembatalan di tengah jalan.
		if st, _ := w.repo.broadcastStatus(ctx, b.ID); st == "canceled" {
			return
		}
		rec := &recs[i]
		msg, sendErr := w.svc.SendTemplate(ctx, rec.ContactID, b.TemplateName, b.TemplateLang, components, b.Category)
		if sendErr != nil {
			_ = w.repo.markRecipient(ctx, rec, "failed", "", sendErr.Error())
		} else {
			waID := ""
			if msg != nil {
				waID = msg.WAMessageID
			}
			_ = w.repo.markRecipient(ctx, rec, "sent", waID, "")
		}
		time.Sleep(w.perMsgDelay)
	}
	_ = w.repo.finalizeIfDone(ctx, b.ID)
}
