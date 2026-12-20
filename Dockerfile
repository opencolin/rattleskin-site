FROM oven/bun:1-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
ENV PORT=3477
ENV RATTLESKIN_DB=/var/data/rattleskin.sqlite
EXPOSE 3477
CMD ["bun", "src/server.ts"]
