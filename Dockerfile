FROM golang:1.27 AS build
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
COPY --from=build /data/ /app/data/
COPY --from=build /sana /usr/local/bin/sana
ENV PORT=3000
EXPOSE 3000
CMD ["/usr/local/bin/sana", "serve", "data"]
