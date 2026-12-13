FROM oven/bun:1 AS web
WORKDIR /web
COPY web/package.json web/bun.lock ./
RUN bun install --frozen-lockfile
COPY web/ ./
RUN bun run build

FROM golang:1.27 AS go
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd/ cmd/
COPY internal/ internal/
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /sana ./cmd/sana
COPY data/ /data/
RUN /sana derive /data && rm /data/examples.jsonl

FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /app
COPY --from=go /sana /usr/local/bin/sana
COPY --from=go /data/ /app/data/
COPY --from=web /web/build/ /app/web/
ENV PORT=3000
EXPOSE 3000
CMD ["/usr/local/bin/sana", "serve", "data", "web"]
