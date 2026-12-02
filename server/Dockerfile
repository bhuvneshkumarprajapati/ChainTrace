FROM node:22-alpine AS patched-base
# CVE-2026-124709: use signed Alpine repository packages, not a scan exception.
# CVE-2026-140044: upgrade all affected BusyBox subpackages together.
RUN apk add --no-cache --upgrade 'libcrypto3>=3.5.9-r2' 'libssl3>=3.5.9-r2' \
    'busybox>=1.37.0-r32' 'busybox-binsh>=1.37.0-r32' 'ssl_client>=1.37.0-r32'

FROM patched-base AS dependencies
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

FROM patched-base AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY --from=dependencies /app/node_modules ./node_modules
COPY src ./src
USER node
EXPOSE 5000
CMD ["node", "src/server.js"]
