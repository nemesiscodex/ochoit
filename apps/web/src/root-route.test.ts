import { existsSync } from "node:fs";

import { expect, it } from "vitest";

import { presentations } from "@/features/machines/presentation";
import { Route } from "@/routes/__root";

const siteUrl = "https://ochoit.nemesiscodex.org";

it("links only to icons, share images and machine stills that exist", async () => {
  const head = await Route.options.head?.({} as never);
  const files = [
    ...(head?.links ?? []).map((link) => link?.href),
    ...(head?.meta ?? []).map((meta) => (meta && "content" in meta ? meta.content : undefined)),
    ...Object.values(presentations).map(({ image }) => image),
  ]
    .map((path) => path?.replace(siteUrl, ""))
    .filter((path) => path !== undefined && /^\/(?!src|assets).*\.(png|ico|webp)$/.test(path));

  expect(files.length).toBeGreaterThan(5);
  expect(files.filter((path) => !existsSync(`public${path}`))).toEqual([]);
});
