# Cloudflare Workers

- `site`: every page, from files built in advance
- `engine`: search, suggestions, Esimerkit searches and Tyhmennys (Go as WebAssembly)

Needs the Workers Paid plan ($5/month).

## Deploy

    npx wrangler@4.173.1 login
    make deploy

The first deploy uploads about 1 GB. Later ones upload only files that changed.
Try it at the `aaropus.<account>.workers.dev` address that the command prints.

## Move the domain

Add this to `site/wrangler.jsonc` and run `make deploy`:

    "workers_dev": false,
    "routes": [{ "pattern": "DOMAIN/*", "zone_name": "DOMAIN" }]

The DNS record to Railway stays as it is. To go back, delete the route in the Cloudflare
dashboard (Workers & Pages > aaropus > Settings > Domains & Routes).

## Local

    make workers
    CHOKIDAR_USEPOLLING=1 npx wrangler@4.173.1 dev -c cloudflare/site/wrangler.jsonc -c cloudflare/engine/wrangler.jsonc
