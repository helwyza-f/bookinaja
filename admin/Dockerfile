FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production

# Artefak dikirim GitHub Actions hasil `next build` (output: standalone).
COPY .next/standalone ./
COPY .next/static ./.next/static
COPY public ./public

EXPOSE 3000
CMD ["node", "server.js"]
