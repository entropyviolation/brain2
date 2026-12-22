import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { acceptCartEnvelope, handleShoppingCartApi, safeCartId } from "./shopping-cart-api.mjs"

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

function mockRes() {
  const chunks: Buffer[] = []
  let status = 0
  return {
    get status() {
      return status
    },
    body() {
      return JSON.parse(Buffer.concat(chunks).toString("utf8") || "null")
    },
    writeHead(code: number) {
      status = code
    },
    end(data?: string | Buffer) {
      if (data) chunks.push(Buffer.from(data))
    },
  }
}

function mockReq(method: string, remoteAddress: string, body = "", origin = "chrome-extension://abc") {
  return {
    method,
    headers: origin ? { origin } : {},
    socket: { remoteAddress },
    on(event: string, cb: (arg?: Buffer) => void) {
      if (event === "data" && body) cb(Buffer.from(body))
      if (event === "end") cb()
    },
    destroy() {},
  }
}

const CART = {
  brain2: "shopping-cart",
  profile: "Work",
  store: "Amazon",
  storeKey: "amazon",
  url: "https://www.amazon.com/cart",
  readAt: 1_700_000_000_000,
  subtotal: 41.5,
  items: [
    { productId: "B000TEST01", name: "Canvas Tote Bag, Navy", url: "https://www.amazon.com/dp/B000TEST01", image: "https://m.media-amazon.com/images/I/a.jpg", price: 12.5, quantity: 1, variant: "Color: Navy", delivery: "", selected: true },
    { productId: "B000TEST02", name: "Desk Lamp", url: "javascript:alert(1)", image: "http://insecure/a.jpg", price: 29, quantity: 2 },
    { productId: "", name: "no id" },
  ],
}

describe("acceptCartEnvelope", () => {
  it("keeps good rows and drops unsafe links", () => {
    const env = acceptCartEnvelope(CART)!
    expect(env.items).toHaveLength(2)
    expect(env.items[1].url).toBe("")
    expect(env.items[1].image).toBe("")
    expect(env.items[1].quantity).toBe(2)
  })
  it("refuses other shapes", () => {
    expect(acceptCartEnvelope({ brain2: "chrome-history" })).toBeNull()
    expect(acceptCartEnvelope({ ...CART, storeKey: "" })).toBeNull()
  })
  it("names one file per store and profile", () => {
    expect(safeCartId("amazon", "Work Chrome")).toBe("amazon__work-chrome.json")
  })
})

describe("handleShoppingCartApi", () => {
  it("stores, lists and acks only the read it was given", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "cart-inbox-"))
    dirs.push(dir)
    let res = mockRes()
    await handleShoppingCartApi(mockReq("POST", "127.0.0.1", JSON.stringify(CART)) as never, res as never, "/api/shopping-cart", { inboxDir: dir })
    expect(res.status).toBe(200)
    res = mockRes()
    await handleShoppingCartApi(mockReq("GET", "127.0.0.1") as never, res as never, "/api/shopping-cart", { inboxDir: dir })
    const files = res.body().files
    expect(files).toHaveLength(1)
    // A stale ack (older read) leaves the file.
    res = mockRes()
    await handleShoppingCartApi(mockReq("POST", "127.0.0.1", JSON.stringify({ acks: [{ id: files[0].id, readAt: 1 }] })) as never, res as never, "/api/shopping-cart/ack", { inboxDir: dir })
    expect(res.body().removed).toBe(0)
    res = mockRes()
    await handleShoppingCartApi(mockReq("POST", "127.0.0.1", JSON.stringify({ acks: [{ id: files[0].id, readAt: CART.readAt }] })) as never, res as never, "/api/shopping-cart/ack", { inboxDir: dir })
    expect(res.body().removed).toBe(1)
  })
  it("refuses other machines", async () => {
    const res = mockRes()
    await handleShoppingCartApi(mockReq("POST", "10.0.0.9", JSON.stringify(CART)) as never, res as never, "/api/shopping-cart", { inboxDir: "/nonexistent" })
    expect(res.status).toBe(403)
  })
})
