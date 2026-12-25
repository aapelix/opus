let theme: string | null | undefined;
try {
	theme = localStorage.getItem("theme");
} catch {}
if (theme !== "dark" && theme !== "light") theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
document.documentElement.dataset.theme = theme;
export {};
