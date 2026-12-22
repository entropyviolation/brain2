/**
 * extensions/chrome-history/cart.js — Send the cart on this page to Brain2.
 *
 * Runs on pages whose path names a cart, basket, bag or trolley, on any site
 * (manifest `content_scripts`). On a Shopify store it asks the store for its
 * own cart JSON first (`/cart.js`, same site, signed in as the page is); on
 * any other store it reads the page with `cart-readers.js`. It reads once the
 * page settles and again whenever the page changes. A cart with no rows, or
 * one that reads the same as last time, is not sent. Nothing is clicked.
 */
;(function () {
  const readers = globalThis.Brain2CartReaders
  if (!readers || !readers.isCartPath(window.location)) return
  let lastPrint = ""
  let timer = 0
  let shopify = readers.shopifyCartUrl(window.location) ? "unknown" : "no"

  async function shopifyCart() {
    if (shopify === "no") return null
    try {
      const res = await fetch(readers.shopifyCartUrl(window.location), {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      })
      const type = res.headers.get("content-type") || ""
      const cart = res.ok && type.includes("json") ? readers.readShopifyCart(await res.json(), document, window.location) : null
      shopify = cart ? "yes" : "no"
      return cart
    } catch {
      shopify = "no"
      return null
    }
  }

  async function send() {
    const cart = (await shopifyCart()) || readers.readCart(document, window.location)
    if (!cart || !cart.items.length) return
    const print = readers.cartPrint(cart)
    if (print === lastPrint) return
    lastPrint = print
    chrome.runtime.sendMessage({ type: "cart", cart }).catch(() => {
      lastPrint = ""
    })
  }

  function soon(ms) {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void send(), ms)
  }

  soon(1500)
  new MutationObserver(() => soon(2500)).observe(document.body, { childList: true, subtree: true })
})()
