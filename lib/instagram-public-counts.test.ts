import { describe, expect, it } from "vitest"
import {
  fetchInstagramPublicCounts,
  normalizeInstagramHandle,
  parsePublicCountsPage,
} from "@/lib/instagram-public-counts.mjs"

const nextData = (data: unknown) =>
  `<html><head></head><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: { pageProps: { trpcState: { json: { queries: [{ state: { data: { other: 1 } } }, { state: { data } }] } } } },
  })}</script></body></html>`

const ada = {
  username: "ada.lovelace",
  displayName: "Ada Lovelace",
  followers: "1204512",
  following: 91,
  mediaCount: 5040,
  stats: { followers: 37, following: 2, mediaCount: 1 },
}

describe("normalizeInstagramHandle", () => {
  it("takes @names, links and stray case", () => {
    expect(normalizeInstagramHandle(" @Ada.Lovelace ")).toBe("ada.lovelace")
    expect(normalizeInstagramHandle("https://www.instagram.com/carl_jung/?hl=en")).toBe("carl_jung")
    expect(normalizeInstagramHandle("not a handle!")).toBeNull()
    expect(normalizeInstagramHandle("")).toBeNull()
  })
})

describe("parsePublicCountsPage", () => {
  it("reads exact counts from the page JSON", () => {
    expect(parsePublicCountsPage(nextData(ada), "ada.lovelace")).toEqual({
      followers: 1204512,
      following: 91,
      posts: 5040,
      displayName: "Ada Lovelace",
    })
  })

  it("skips a stats block for another account", () => {
    expect(parsePublicCountsPage(nextData({ ...ada, username: "someone.else" }), "ada.lovelace")).toBeNull()
  })

  it("falls back to the visible text", () => {
    const html = `<div><p>followers</p><p>1,204,512</p><p>following</p><p>91</p><p>media Count</p><p>5,040</p></div>`
    expect(parsePublicCountsPage(html, "ada.lovelace")).toEqual({
      followers: 1204512,
      following: 91,
      posts: 5040,
      displayName: null,
    })
  })

  it("returns null for a page with no counts", () => {
    expect(parsePublicCountsPage("<html>Not found</html>", "ada.lovelace")).toBeNull()
  })
})

describe("fetchInstagramPublicCounts", () => {
  it("fetches one page and returns the counts", async () => {
    const seen: string[] = []
    const fetchImpl = (async (url: string) => {
      seen.push(url)
      return new Response(nextData(ada), { status: 200 })
    }) as unknown as typeof fetch
    const c = await fetchInstagramPublicCounts("@Ada.Lovelace", { fetchImpl })
    expect(seen).toEqual(["https://socialblade.com/instagram/user/ada.lovelace"])
    expect(c).toMatchObject({ handle: "ada.lovelace", followers: 1204512, following: 91, posts: 5040 })
  })

  it("stops at a bot check", async () => {
    const fetchImpl = (async () =>
      new Response("", { status: 403, headers: { "cf-mitigated": "challenge" } })) as unknown as typeof fetch
    await expect(fetchInstagramPublicCounts("ada.lovelace", { fetchImpl })).rejects.toThrow("bot check")
  })

  it("throws plainly on a bad status", async () => {
    const fetchImpl = (async () => new Response("", { status: 404 })) as unknown as typeof fetch
    await expect(fetchInstagramPublicCounts("ada.lovelace", { fetchImpl })).rejects.toThrow("HTTP 404")
  })
})
