import { Raw } from "./raw.tsx";
import type { Site } from "./page.ts";

export const Termi = ({ word, url, main, site }: { word: string; url: string; main: string; site: Site }) => (
	<div itemscope itemtype="https://schema.org/DefinedTerm">
		<Raw html={main} />
		<meta itemprop="name" content={word} />
		<link itemprop="url" href={url} />
		<div itemprop="inDefinedTermSet" itemscope itemtype="https://schema.org/DefinedTermSet" hidden>
			<meta itemprop="name" content="aaropus" />
			<meta itemprop="inLanguage" content="fi" />
			<link itemprop="url" href={`${site.host}/`} />
		</div>
	</div>
);
