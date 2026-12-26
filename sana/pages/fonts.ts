import type { AtRule } from "csstype";
import type { Site } from "./page.ts";
import { css } from "./style.ts";

/** Most pages need only the letters in MOST: see scripts/subset_font.sh. */
const MOST = "U+20-7E,U+A0,U+AB,U+B0,U+B4,U+B7,U+BB,U+BD,U+C4-C5,U+D6-D7,U+E0-E2,U+E4-E9,U+EC-ED,U+F0,U+F2-F3,U+F5-F6,U+FA,U+FC-FE,U+101,U+103,U+111,U+113,U+115,U+12B,U+13A,U+144,U+14B,U+14D,U+14F,U+155,U+15B,U+160-161,U+16B,U+16D,U+17A,U+17D-17E,U+2009-200A,U+2010-2011,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+2026,U+2060,U+20AC,U+2190-2193,U+2212";
const RARE = "U+A1-AA,U+AC-AF,U+B1-B3,U+B5-B6,U+B8-BA,U+BC,U+BE-C3,U+C6-D5,U+D8-DF,U+E3,U+EA-EB,U+EE-EF,U+F1,U+F4,U+F7-F9,U+FB,U+FF-100,U+102,U+104-110,U+112,U+114,U+116-12A,U+12C-139,U+13B-143,U+145-14A,U+14C,U+14E,U+150-154,U+156-15A,U+15C-15F,U+162-16A,U+16C,U+16E-179,U+17B-17C,U+17F,U+218-21B,U+2BC,U+2C6,U+2DA,U+2DC,U+1E9E,U+2000-2008,U+200B-200F,U+2012,U+2015-2017,U+201B,U+201F-2021,U+2023-2025,U+2027-205F,U+2061-206F,U+2122,U+2194-2199,U+2215,U+FF0B";

const font = (src: string, unicodeRange: string): AtRule.FontFace => ({ fontFamily: "Katagami", fontWeight: "400 700", fontDisplay: "swap", src: `url(${src})`, unicodeRange });

/** alike is a font of the device in the size of ours, shown until ours is there. */
const alike = (name: string, sizeAdjust: string, ascentOverride: string, descentOverride: string): AtRule.FontFace => ({
	fontFamily: `Katagami${name}`,
	src: `local("${name}")`,
	sizeAdjust,
	ascentOverride,
	descentOverride,
	lineGapOverride: "0%",
});

export function fonts(site: Site): string {
	const all = [
		font(site.path("KatagamiSans.woff2"), MOST),
		font(site.path("KatagamiSansRare.woff2"), RARE),
		alike("Arial", "105.8%", "91.7%", "22.7%"),
		alike("Roboto", "116.1%", "83.5%", "20.7%"),
	];
	return all.map((face) => `@font-face{${css(face)}}`).join("");
}
