FROM node:22-alpine
RUN apk add --no-cache chromium font-noto font-noto-emoji ttf-liberation
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY servidor.js ./
CMD ["node", "servidor.js"]
