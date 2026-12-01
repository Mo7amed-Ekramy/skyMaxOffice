# SkyMax Office Services — production image
# Requires a Docker host on the office network. The SQLite database lives in
# ./data on the host (mounted as a volume), so backups = copying that folder.
FROM node:24-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

EXPOSE 3000
# Bind to all interfaces so staff devices on the office LAN can reach the app.
CMD ["npx", "next", "start", "-H", "0.0.0.0", "-p", "3000"]
