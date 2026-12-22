/**
 * extensions/chrome-history/cart-readers.js — Read a store's cart page into rows.
 *
 * A classic script (content scripts cannot import). It sets
 * `globalThis.Brain2CartReaders`, which `cart.js` calls, and which
 * `cart-readers.test.ts` loads into jsdom.
 *
 * Amazon has its own exact reader; every other store's cart page is read by
 * `generic` (product picture + price + one product link = one row), and a
 * Shopify store's cart JSON by `readShopifyCart`. A reader reads only the cart:
 * names, links, pictures, prices, quantities, the size / colour lines and the
 * delivery line. It never clicks, never follows a link and never reads account
 * or payment parts of the page.
 */
;(function () {
  function text(el) {
    return el ? String(el.textContent || "").replace(/\s+/g, " ").trim() : ""
  }

  function first(root, selectors) {
    for (const sel of selectors) {
      const el = root.querySelector(sel)
      if (el) return el
    }
    return null
  }

  /** "$14.99" / "14.99" / "1,234.50" → 14.99. Null when no number is there. */
  function money(raw) {
    const m = String(raw || "").replace(/,/g, "").match(/(\d+(?:\.\d{1,2})?)/)
    if (!m) return null
    const n = Number(m[1])
    return Number.isFinite(n) ? n : null
  }

  function absolute(href, base) {
    if (!href) return ""
    try {
      return new URL(href, base).href
    } catch {
      return ""
    }
  }

  /** Drop tracking from a product link; keep the /dp/ASIN path when there is one. */
  function cleanAmazonLink(href, base, asin) {
    const abs = absolute(href, base)
    let origin = ""
    try {
      origin = new URL(base).origin
    } catch {
      origin = "https://www.amazon.com"
    }
    if (asin) return `${origin}/dp/${asin}`
    if (!abs) return ""
    const m = abs.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/)
    return m ? `${origin}/dp/${m[1]}` : abs.split("?")[0]
  }

  /** The biggest picture an Amazon image URL can name: drop the size code (`._SS100_`). */
  function amazonImage(src) {
    if (!src || src.startsWith("data:")) return ""
    return src.replace(/\._[^/]*_\.(jpg|jpeg|png|webp)$/i, ".$1")
  }

  function amazonStoreName(host) {
    const tld = String(host || "").replace(/^.*?amazon\./, "")
    return tld && tld !== "com" ? `Amazon ${tld}` : "Amazon"
  }

  const amazon = {
    key: "amazon",
    matches(loc) {
      return /(^|\.)amazon\.[a-z.]+$/i.test(loc.hostname) && /^\/(cart|gp\/cart)/.test(loc.pathname)
    },
    read(doc, loc) {
      const active = first(doc, ["#sc-active-cart", '[data-name="Active Items"]', "#activeCartViewForm"]) || doc
      const rows = Array.from(active.querySelectorAll("[data-asin]")).filter(
        (el) => el.getAttribute("data-asin") && (el.classList.contains("sc-list-item") || el.hasAttribute("data-itemid") || el.hasAttribute("data-price")),
      )
      const seen = new Set()
      const items = []
      for (const row of rows) {
        const asin = row.getAttribute("data-asin") || ""
        // Saved-for-later rows sit outside the active cart but share the markup.
        if (row.closest("#sc-saved-cart, [data-name='Saved Items']")) continue
        if (row.getAttribute("data-itemtype") === "saved") continue
        if (seen.has(asin)) continue
        seen.add(asin)
        const titleEl = first(row, [".sc-product-title .a-truncate-full", ".sc-product-title", ".sc-item-product-title-cont", "a.sc-product-link"])
        const img = first(row, ["img.sc-product-image", ".sc-product-image img", "img"])
        const linkEl = first(row, ["a.sc-product-link", ".sc-item-product-title-cont a", "a[href*='/dp/']", "a[href*='/gp/product/']"])
        const name = text(titleEl) || (img && img.getAttribute("alt")) || ""
        if (!name) continue
        const priceAttr = row.getAttribute("data-price")
        const price = money(priceAttr) ?? money(text(first(row, [".sc-product-price", ".a-price .a-offscreen", ".sc-price"])))
        const qtyAttr = Number(row.getAttribute("data-quantity"))
        const qtyText = Number(text(first(row, ["[data-a-selector='value']", ".a-dropdown-prompt", "input[name='quantityBox']"])))
        const quantity = Number.isFinite(qtyAttr) && qtyAttr > 0 ? qtyAttr : Number.isFinite(qtyText) && qtyText > 0 ? qtyText : 1
        const variant = Array.from(row.querySelectorAll(".sc-product-variation"))
          .map((el) => text(el).replace(/\s*:\s*/, ": "))
          .filter(Boolean)
          .join(" · ")
        const delivery = text(
          first(row, [".sc-delivery-messaging", "[data-csa-c-content-id*='delivery']", ".sc-item-delivery-message"]),
        )
        const checkbox = row.querySelector("input[type='checkbox']")
        items.push({
          productId: asin,
          name: name.slice(0, 400),
          url: cleanAmazonLink(linkEl && linkEl.getAttribute("href"), loc.href, asin),
          image: amazonImage(img ? img.getAttribute("src") || "" : ""),
          price,
          quantity,
          variant: variant.slice(0, 200),
          delivery: delivery.slice(0, 200),
          selected: checkbox ? Boolean(checkbox.checked) : row.getAttribute("data-isselected") !== "0",
        })
      }
      const subtotal = money(text(first(doc, ["#sc-subtotal-amount-activecart", "#sc-subtotal-amount-buybox"])))
      const tld = loc.hostname.replace(/^.*?amazon\./, "")
      const currency = { "co.uk": "GBP", ca: "CAD", "com.au": "AUD", de: "EUR", fr: "EUR", it: "EUR", es: "EUR", "co.jp": "JPY", in: "INR" }[tld] || "USD"
      return { store: amazonStoreName(loc.hostname), storeKey: "amazon", currency, subtotal, items }
    },
  }

  // ---- Any store --------------------------------------------------------------
  // A cart page is a path segment named cart / basket / bag / trolley. A row is
  // the smallest block around one product picture that also holds a price and
  // links to one product. Blocks inside "recommended", "saved for later",
  // header, nav and footer are not the cart.

  const CART_PATH = /(^|[/_-])(cart|basket|bag|trolley|shoppingcart|shopping-cart|shopping-bag|shoppingbag|viewcart)([/_.-]|$)/i
  const SKIP_SECTION = /recommend|also[- ]?(like|bought|viewed)|similar|saved[- ]?for[- ]?later|save-for-later|wish ?list|sponsored|recently|carousel|upsell|cross-?sell|you[- ]may|frequently|suggest/i
  const ACTION = /^(remove|delete|edit|update|save|move|add|change|undo|×|x)\b/i
  const ACTION_HREF = /remove|delete|wishlist|save-?for-?later|update|javascript:/i
  const PRICE_RE = /(?:(?:US|CA|C|A|AU|NZ|HK|S)?\$|£|€|¥|₹|₩|R\$)\s?\d[\d,.\s]*\d|(?:(?:US|CA|C|A|AU|NZ|HK|S)?\$|£|€|¥|₹|₩|R\$)\s?\d|\d[\d.,\s]*\d\s?(?:€|kr|zł|Kč|CHF|Ft|lei)/g
  const SYMBOL_CURRENCY = { "£": "GBP", "€": "EUR", "¥": "JPY", "₹": "INR", "₩": "KRW", "R$": "BRL", "CA$": "CAD", "C$": "CAD", "A$": "AUD", "AU$": "AUD", "NZ$": "NZD", "HK$": "HKD", "S$": "SGD", kr: "SEK", "zł": "PLN", CHF: "CHF" }

  /** "1.234,50 €" and "$1,234.50" both → 1234.5. */
  function priceNumber(raw) {
    let s = String(raw || "").replace(/[^\d.,]/g, "")
    if (!s) return null
    const lastComma = s.lastIndexOf(",")
    const lastDot = s.lastIndexOf(".")
    if (lastComma > lastDot && s.length - lastComma - 1 === 2) s = s.replace(/\./g, "").replace(",", ".")
    else s = s.replace(/,/g, "")
    const n = Number(s)
    return Number.isFinite(n) ? n : null
  }

  function pricesIn(str) {
    const out = []
    for (const m of String(str || "").matchAll(PRICE_RE)) {
      const value = priceNumber(m[0])
      if (value != null) out.push({ value, raw: m[0].trim() })
    }
    return out
  }

  function currencyOf(raw, fallback) {
    const sym = (String(raw).match(/(?:[A-Z]{1,2})?\$|£|€|¥|₹|₩|kr|zł|CHF/) || [""])[0]
    return SYMBOL_CURRENCY[sym] || (sym === "$" || sym === "US$" ? "USD" : fallback || "USD")
  }

  function isStruck(el, row) {
    for (let n = el; n && n !== row; n = n.parentElement) {
      if (/^(S|DEL|STRIKE)$/.test(n.tagName)) return true
      const cls = `${n.getAttribute("class") || ""} ${n.getAttribute("data-testid") || ""}`
      if (/strike|was-?price|compare|original|list-?price|regular-?price|old-?price/i.test(cls)) return true
    }
    return false
  }

  function skipped(el, doc) {
    for (let n = el; n && n !== doc.body && n !== doc.documentElement; n = n.parentElement) {
      if (/^(HEADER|NAV|FOOTER|ASIDE)$/.test(n.tagName)) return true
      const tag = [n.id, n.getAttribute("class"), n.getAttribute("aria-label"), n.getAttribute("data-testid")].filter(Boolean).join(" ")
      if (tag && SKIP_SECTION.test(tag)) return true
      for (const h of n.querySelectorAll(":scope > h1, :scope > h2, :scope > h3, :scope > header > h2")) {
        if (SKIP_SECTION.test(text(h))) return true
      }
    }
    return false
  }

  function imgSrc(img, base) {
    const lazy = img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || img.getAttribute("data-original")
    let src = lazy || img.getAttribute("src") || ""
    const set = img.getAttribute("srcset") || img.getAttribute("data-srcset")
    if (set) {
      // The widest candidate in a srcset.
      const best = set
        .split(",")
        .map((part) => part.trim().split(/\s+/))
        .map(([url, w]) => ({ url, w: parseFloat(w) || 0 }))
        .sort((a, b) => b.w - a.w)[0]
      if (best && best.url) src = best.url
    }
    if (!src || src.startsWith("data:")) return ""
    return absolute(src, base)
  }

  function usableImg(img) {
    const w = Number(img.getAttribute("width"))
    const h = Number(img.getAttribute("height"))
    if ((w && w <= 40) || (h && h <= 40)) return false
    const tag = `${img.getAttribute("src") || ""} ${img.getAttribute("alt") || ""} ${img.getAttribute("class") || ""}`
    return !/logo|icon|sprite|badge|flag|payment|rating|star|spinner|pixel/i.test(tag)
  }

  function productLinks(el, base) {
    const out = new Map()
    for (const a of el.querySelectorAll("a[href]")) {
      const href = a.getAttribute("href") || ""
      if (!href || href.startsWith("#") || ACTION_HREF.test(href) || ACTION.test(text(a))) continue
      const abs = absolute(href, base)
      if (!abs) continue
      const key = abs.split("#")[0]
      if (!out.has(key)) out.set(key, [])
      out.get(key).push(a)
    }
    return out
  }

  function leafTexts(row) {
    const out = []
    for (const el of row.querySelectorAll("*")) {
      if (el.children.length) continue
      const t = text(el)
      if (t) out.push({ el, t })
    }
    return out
  }

  function quantityOf(row) {
    const field = row.querySelector(
      "input[name*='qty' i], input[name*='quantity' i], input[aria-label*='quantity' i], input[type='number'], select[name*='qty' i], select[name*='quantity' i], select[aria-label*='quantity' i]",
    )
    const fromField = field ? Number(field.value || field.getAttribute("value")) : NaN
    if (Number.isFinite(fromField) && fromField > 0) return fromField
    const m = text(row).match(/\b(?:qty|quantity)\s*:?\s*(\d{1,3})\b/i)
    return m ? Number(m[1]) : 1
  }

  /** The row's unit price: not a struck-out one, and not the line total when both show. */
  function rowPrice(row, qty) {
    const found = []
    for (const { el, t } of leafTexts(row)) {
      if (isStruck(el, row)) continue
      for (const p of pricesIn(t)) found.push(p)
    }
    if (!found.length) {
      const any = pricesIn(text(row))
      return any.length ? any[0] : null
    }
    if (qty > 1) {
      for (const p of found) if (found.some((q) => Math.abs(q.value - p.value * qty) < 0.011)) return p
    }
    return found[0]
  }

  function storeNameOf(doc, loc) {
    const meta = doc.querySelector("meta[property='og:site_name'], meta[name='application-name'], meta[name='apple-mobile-web-app-title']")
    const named = meta ? String(meta.getAttribute("content") || "").trim() : ""
    if (named && named.length <= 30 && !/cart|basket|checkout/i.test(named)) return named
    const parts = loc.hostname.replace(/^www\d?\./, "").split(".")
    // shop.example.co.uk → example
    const label = parts.length > 2 && parts[parts.length - 2].length <= 3 ? parts[parts.length - 3] : parts[Math.max(0, parts.length - 2)]
    return label ? label.charAt(0).toUpperCase() + label.slice(1) : "Store"
  }

  function storeKeyOf(loc) {
    return loc.hostname.replace(/^www\d?\./, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)
  }

  function idFromLink(url, name) {
    if (url) {
      try {
        const u = new URL(url)
        const v = u.searchParams.get("variant") || u.searchParams.get("sku") || u.searchParams.get("pid") || u.searchParams.get("id")
        if (v) return v.slice(0, 60)
        const segs = u.pathname.split("/").filter(Boolean)
        const last = segs[segs.length - 1] || ""
        if (last) return last.replace(/\.(html?|aspx?|php)$/i, "").slice(0, 60)
      } catch {}
    }
    let h = 0
    for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) | 0
    return `n${(h >>> 0).toString(36)}`
  }

  const VARIANT = /^(size|colou?r|style|fit|width|length|material|flavou?r|scent|variant|option|shade|pattern|capacity|edition)\s*:/i
  const DELIVERY = /deliver|arrives|ship|pickup|pick up|dispatch|in stock|get it/i

  function readRow(row, base) {
    const links = productLinks(row, base)
    let url = ""
    let name = ""
    for (const [href, anchors] of links) {
      url = url || href
      for (const a of anchors) {
        const t = text(a)
        if (t.length > name.length && t.length < 300 && !pricesIn(t).length) {
          name = t
          url = href
        }
      }
    }
    const img = Array.from(row.querySelectorAll("img")).find(usableImg)
    if (!name) {
      const h = row.querySelector("h2, h3, h4, [class*='title' i], [class*='name' i]")
      name = (h && text(h)) || (img && String(img.getAttribute("alt") || "").trim()) || ""
    }
    if (!name) return null
    const quantity = quantityOf(row)
    const price = rowPrice(row, quantity)
    const leaves = leafTexts(row)
    const variant = []
    const dts = Array.from(row.querySelectorAll("dt"))
    for (const dt of dts) {
      const dd = dt.nextElementSibling
      if (dd && dd.tagName === "DD") variant.push(`${text(dt).replace(/:$/, "")}: ${text(dd)}`)
    }
    if (!variant.length) {
      for (const { el, t } of leaves) {
        if (VARIANT.test(t) && t.length < 80) variant.push(t.replace(/\s*:\s*/, ": "))
        else if (/:$/.test(t) && VARIANT.test(t) && el.nextSibling) variant.push(`${t.replace(/:$/, "")}: ${String(el.nextSibling.textContent || "").trim()}`)
      }
    }
    const delivery = (leaves.find(({ t }) => DELIVERY.test(t) && t.length < 140) || { t: "" }).t
    const checkbox = row.querySelector("input[type='checkbox']")
    return {
      productId: idFromLink(url, name),
      name: name.slice(0, 400),
      url,
      image: img ? imgSrc(img, base) : "",
      price: price ? price.value : null,
      priceRaw: price ? price.raw : "",
      quantity,
      variant: Array.from(new Set(variant)).join(" · ").slice(0, 200),
      delivery: delivery.slice(0, 200),
      selected: checkbox ? Boolean(checkbox.checked) : true,
    }
  }

  function findRows(doc, base) {
    const rows = new Set()
    for (const img of doc.querySelectorAll("img")) {
      if (!usableImg(img) || skipped(img, doc)) continue
      let row = img.parentElement
      while (row && row !== doc.body) {
        const links = productLinks(row, base)
        const imgs = new Set(Array.from(row.querySelectorAll("img")).filter(usableImg).map((i) => imgSrc(i, base) || i))
        // Grew past one product: this picture's block has no price of its own.
        if (links.size > 1 || (links.size === 0 && imgs.size > 1)) {
          row = null
          break
        }
        if (pricesIn(text(row)).length) break
        row = row.parentElement
      }
      if (row && row !== doc.body) rows.add(row)
    }
    // Keep the innermost block when one row holds another.
    return Array.from(rows).filter((r) => !Array.from(rows).some((o) => o !== r && r.contains(o)))
  }

  function subtotalOf(doc) {
    for (const el of doc.querySelectorAll("*")) {
      if (el.children.length > 3) continue
      const t = text(el)
      if (t.length > 80 || !/^(order\s+)?(sub-?total|total|basket total|cart total)\b/i.test(t)) continue
      if (skipped(el, doc)) continue
      const own = pricesIn(t)
      if (own.length) return own[own.length - 1].value
      const next = el.nextElementSibling && pricesIn(text(el.nextElementSibling))
      if (next && next.length) return next[next.length - 1].value
    }
    return null
  }

  const generic = {
    key: "any",
    matches(loc) {
      return CART_PATH.test(loc.pathname)
    },
    read(doc, loc) {
      const items = []
      const seen = new Set()
      for (const row of findRows(doc, loc.href)) {
        const item = readRow(row, loc.href)
        if (!item || seen.has(item.productId)) continue
        seen.add(item.productId)
        items.push(item)
      }
      const firstRaw = (items.find((i) => i.priceRaw) || { priceRaw: "" }).priceRaw
      for (const i of items) delete i.priceRaw
      return { store: storeNameOf(doc, loc), storeKey: storeKeyOf(loc), currency: currencyOf(firstRaw), subtotal: subtotalOf(doc), items }
    },
  }

  // ---- Shopify --------------------------------------------------------------
  // Shopify stores answer `{cart path}.js` with the cart as JSON (title, variant,
  // picture, price in cents, quantity). `cart.js` fetches it from the page's own
  // site, signed in as the page is; this turns it into rows.

  function shopifyCartUrl(loc) {
    const path = loc.pathname.replace(/\/+$/, "")
    return /\/cart$/i.test(path) ? `${loc.origin}${path}.js` : ""
  }

  function readShopifyCart(json, doc, loc) {
    if (!json || !Array.isArray(json.items) || !("token" in json || "item_count" in json)) return null
    const cents = (n) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n) / 100 : null)
    const items = json.items.map((it) => {
      const url = absolute(it.url || "", loc.href)
      const variant = Array.isArray(it.options_with_values)
        ? it.options_with_values.filter((o) => o && o.value && o.value !== "Default Title").map((o) => `${o.name}: ${o.value}`).join(" · ")
        : it.variant_title && it.variant_title !== "Default Title" ? it.variant_title : ""
      const image = it.image || (it.featured_image && it.featured_image.url) || ""
      return {
        productId: String(it.variant_id || it.id || it.key || ""),
        name: String(it.product_title || it.title || "").slice(0, 400),
        url: url ? url.split("?")[0] + (it.variant_id ? `?variant=${it.variant_id}` : "") : "",
        image: image ? absolute(image, loc.href) : "",
        price: cents(it.final_price ?? it.price),
        quantity: typeof it.quantity === "number" && it.quantity > 0 ? it.quantity : 1,
        variant: String(variant).slice(0, 200),
        delivery: "",
        selected: true,
      }
    }).filter((i) => i.productId && i.name)
    return {
      store: storeNameOf(doc, loc),
      storeKey: storeKeyOf(loc),
      currency: typeof json.currency === "string" ? json.currency : "USD",
      subtotal: cents(json.items_subtotal_price ?? json.total_price),
      items,
      url: loc.href.split("?")[0],
      readAt: Date.now(),
    }
  }

  // Exact readers first; `generic` takes any other cart page.
  const readers = [amazon, generic]

  /** The cart on this page, or null when the page is not a cart page. */
  function readCart(doc, loc) {
    const reader = readers.find((r) => r.matches(loc))
    if (!reader) return null
    const cart = reader.read(doc, loc)
    return { ...cart, url: loc.href.split("?")[0], readAt: Date.now() }
  }

  /** Same cart twice reads the same: product, quantity and price. */
  function cartPrint(cart) {
    return cart.items.map((i) => `${i.productId}:${i.quantity}:${i.price ?? ""}`).join("|")
  }

  globalThis.Brain2CartReaders = {
    readCart,
    readShopifyCart,
    shopifyCartUrl,
    cartPrint,
    money,
    priceNumber,
    amazonImage,
    storeNameOf,
    isCartPath: (loc) => readers.some((r) => r.matches(loc)),
    readers,
  }
})()
