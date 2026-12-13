import posthog from "posthog-js";
import { browser } from "$app/env";
import { onMount } from "svelte";

export const ssr = false;
export const prerender = false;

export const load = async () => {
  if (browser) {
    posthog.init("phc_Cgm8mfeQJYpXGgQk8VqJQZnFBaHXoCUr9EsyXwmqBKDz", {
      api_host: "https://j.aapelix.dev",
      defaults: "2026-08-30",
    });
  }

  return;
};
