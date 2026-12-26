import { jsxTemplate } from "preact/jsx-runtime";

/** Raw is HTML that is ready. */
export const Raw = ({ html }: { html: string }) => jsxTemplate([html]);
