const KEY = 'sana-text';

export function savedText(): string {
	try {
		return sessionStorage.getItem(KEY) ?? '';
	} catch {
		return '';
	}
}

export function saveText(text: string) {
	try {
		sessionStorage.setItem(KEY, text);
	} catch {}
}

export function bold(s: string): { text: string; bold: boolean }[] {
	return s.split('**').map((text, i) => ({ text, bold: i % 2 === 1 }));
}

export async function copy(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		return false;
	}
}
