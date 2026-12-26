import home from "../web/ts/home.ts" with { type: "file" };
import common from "../web/ts/site.ts" with { type: "file" };
import theme from "../web/ts/theme.ts" with { type: "file" };
import type { ComponentChildren } from "preact";
import { BAR, Bar } from "./bar.tsx";
import { fonts } from "./fonts.ts";
import { FOOT, Foot } from "./foot.tsx";
import { PAGE, ROOT } from "./look.ts";
import type { Meta, Site } from "./page.ts";
import { css } from "./style.ts";

/** SCRIPTS are those of the front page, of the other pages, and what sets the colours. */
export const SCRIPTS = { home, common, theme };

const RULES = {
	prerender: [
		{
			where: { and: [{ href_matches: "/*" }, { not: { href_matches: "/tyhmennys*" } }, { not: { selector_matches: "[target=_blank]" } }] },
			eagerness: "moderate",
		},
	],
};

/** Preview is what other sites and apps show of a link to a page. */
function Preview({ meta, description, site }: { meta: Meta; description: string; site: Site }) {
	const all = {
		site_name: "aaropus",
		type: "website",
		locale: "fi_FI",
		title: meta.title.replace(/ – aaropus$/, ""),
		description,
		url: `${site.host}${meta.path}${meta.asks ?? ""}`,
		image: site.host + site.path("preview.png"),
	};
	return (
		<>
			{Object.entries(all).map(([k, v]) => <meta property={`og:${k}`} content={v} />)}
			<meta name="twitter:card" content="summary" />
		</>
	);
}

interface Needs {
	meta: Meta;
	site: Site;
	/** theme is the script that sets the colours before anything shows. */
	theme: string;
	children: ComponentChildren;
}

/** Base is a whole page. */
export function Base({ meta, site, theme, children }: Needs) {
	const { path, isHome, noindex } = meta;
	const description = meta.description || "aaropus - suomen kielen sanakirja";
	const scripts = [isHome ? home : common, ...(meta.script ? [meta.script] : [])];
	// The styles are in the page, so that it shows at once.
	const styles = [ROOT, ...(isHome ? [FOOT] : [PAGE, BAR, FOOT]), ...(meta.styles ?? [])];
	return (
		<html lang="fi">
			<head>
				<meta charset="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<meta name="description" content={description} />
				<title>{meta.title}</title>
				{noindex && <meta name="robots" content="noindex" />}
				{path && <link rel="canonical" href={site.host + path} />}
				{path && !noindex && <Preview meta={meta} description={description} site={site} />}
				<link rel="icon" type="image/png" href={site.path("logo.png")} />
				<link rel="preload" href={site.path("KatagamiSans.woff2")} as="font" type="font/woff2" crossorigin="" />
				<script data-cfasync="false" dangerouslySetInnerHTML={{ __html: theme }} />
				<style dangerouslySetInnerHTML={{ __html: fonts(site) + styles.map(css).join("") }} />
				{scripts.map((file) => <script type="module" src={site.script(file)} data-cfasync="false" />)}
				<script type="speculationrules" dangerouslySetInnerHTML={{ __html: JSON.stringify(RULES) }} />
			</head>
			<body>
				{!isHome && <Bar query={meta.query ?? ""} focus={!!meta.hasFocus} site={site} />}
				<main id="main" tabindex={-1} class={isHome ? "home" : "page"}>{children}</main>
				{!isHome && <Foot path={path} site={site} />}
			</body>
		</html>
	);
}
