// @vitest-environment jsdom
import fs from "node:fs"
import path from "node:path"
import { beforeAll, describe, expect, it } from "vitest"

type Cart = { store: string; storeKey: string; currency: string; subtotal: number | null; items: Record<string, unknown>[] }
type Reader = {
  readCart: (doc: Document, loc: URL) => Cart | null
  readShopifyCart: (json: unknown, doc: Document, loc: URL) => Cart | null
  shopifyCartUrl: (loc: URL) => string
  priceNumber: (raw: string) => number | null
  isCartPath: (loc: URL) => boolean
  cartPrint: (cart: { items: { productId: string; quantity: number; price: number | null }[] }) => string
}

let readers: Reader

beforeAll(() => {
  const src = fs.readFileSync(path.join(__dirname, "cart-readers.js"), "utf8")
  new Function(src)()
  readers = (globalThis as unknown as { Brain2CartReaders: Reader }).Brain2CartReaders
})

// A trimmed copy of the Amazon cart markup, with made-up products.
const PAGE = `
<div id="sc-active-cart">
  <div class="sc-list-item" data-asin="B0TOTE0001" data-price="12.50" data-quantity="1" data-itemtype="active">
    <input type="checkbox" checked />
    <a class="sc-product-link" href="/Canvas-Tote/dp/B0TOTE0001/ref=ox_sc_act_title_1?smid=X&psc=1">
      <img class="sc-product-image" src="https://m.media-amazon.com/images/I/71abc._AC_AA180_.jpg" alt="Canvas Tote Bag" />
    </a>
    <span class="sc-product-title"><span class="a-truncate-full">Canvas Tote Bag, Heavy Cotton, Navy</span></span>
    <ul><li class="sc-product-variation"><span class="a-text-bold">Size:</span> Large</li>
        <li class="sc-product-variation"><span class="a-text-bold">Color:</span> Navy</li></ul>
    <div class="sc-delivery-messaging">FREE delivery Tomorrow, Dec 21</div>
  </div>
  <div class="sc-list-item" data-asin="B0LAMP0002" data-price="29.00" data-quantity="2">
    <a class="sc-product-link" href="/dp/B0LAMP0002"><img class="sc-product-image" src="https://m.media-amazon.com/images/I/81def._SS100_.jpg" alt="" /></a>
    <span class="sc-product-title">Desk Lamp LED Dimmable</span>
  </div>
</div>
<div id="sc-saved-cart">
  <div class="sc-list-item" data-asin="B0SAVED003" data-price="5.00"><span class="sc-product-title">Saved Thing</span></div>
</div>
<span id="sc-subtotal-amount-activecart">$70.50</span>`

describe("Amazon cart reader", () => {
  it("reads active rows with link, picture, price, quantity and variant", () => {
    document.body.innerHTML = PAGE
    const cart = readers.readCart(document, new URL("https://www.amazon.com/cart?ref_=x"))!
    expect(cart.store).toBe("Amazon")
    expect(cart.subtotal).toBe(70.5)
    expect(cart.items).toHaveLength(2)
    expect(cart.items[0]).toMatchObject({
      productId: "B0TOTE0001",
      name: "Canvas Tote Bag, Heavy Cotton, Navy",
      url: "https://www.amazon.com/dp/B0TOTE0001",
      image: "https://m.media-amazon.com/images/I/71abc.jpg",
      price: 12.5,
      quantity: 1,
      variant: "Size: Large · Color: Navy",
      delivery: "FREE delivery Tomorrow, Dec 21",
    })
    expect(cart.items[1]).toMatchObject({ productId: "B0LAMP0002", quantity: 2, price: 29 })
  })

  it("is not a cart on other pages, and prints the same cart the same", () => {
    document.body.innerHTML = PAGE
    expect(readers.readCart(document, new URL("https://www.amazon.com/dp/B0TOTE0001"))).toBeNull()
    const a = readers.readCart(document, new URL("https://www.amazon.com/gp/cart/view.html"))!
    expect(readers.cartPrint(a as never)).toBe("B0TOTE0001:1:12.5|B0LAMP0002:2:29")
  })
})

// ---- Any store (made-up shops and products) ----------------------------------

const TABLE_CART = `
<meta property="og:site_name" content="Fernwood Supply" />
<header><img src="/logo.png" alt="Fernwood logo" /><a href="/account">Account</a></header>
<h1>Your cart</h1>
<table class="shop_table cart">
  <tr class="cart_item">
    <td class="product-remove"><a href="/cart/?remove_item=abc" class="remove">×</a></td>
    <td class="product-thumbnail"><a href="/product/linen-apron/"><img width="300" height="300" src="/img/apron-300.jpg" srcset="/img/apron-300.jpg 300w, /img/apron-900.jpg 900w" alt="" /></a></td>
    <td class="product-name"><a href="/product/linen-apron/">Linen Apron</a><dl class="variation"><dt>Colour:</dt><dd>Sage</dd></dl></td>
    <td class="product-price"><del>$40.00</del> <span class="amount">$32.00</span></td>
    <td class="product-quantity"><input type="number" class="qty" name="cart[abc][qty]" value="2" /></td>
    <td class="product-subtotal"><span class="amount">$64.00</span></td>
  </tr>
  <tr class="cart_item">
    <td class="product-thumbnail"><a href="/product/oak-spoon/"><img src="/img/spoon.jpg" alt="Oak Spoon" /></a></td>
    <td class="product-name"><a href="/product/oak-spoon/">Oak Spoon</a></td>
    <td class="product-price"><span class="amount">$9.50</span></td>
    <td class="product-quantity"><input type="number" name="cart[def][qty]" value="1" /></td>
    <td class="product-subtotal"><span class="amount">$9.50</span></td>
  </tr>
</table>
<div class="cart-totals"><span>Subtotal</span><span>$73.50</span></div>
<section class="related products"><h2>You may also like</h2>
  <div><a href="/product/tea-towel/"><img src="/img/towel.jpg" alt="Tea Towel" /></a><a href="/product/tea-towel/">Tea Towel</a><span>$12.00</span></div>
</section>
<footer><img src="/img/visa.png" alt="Visa" /></footer>`

const CARD_CART = `
<h1>Shopping bag</h1>
<ul>
  <li class="bag-line">
    <a href="/p/wool-scarf-123?color=grey"><img data-src="https://cdn.example.test/scarf.jpg" alt="Wool Scarf" /></a>
    <div><a href="/p/wool-scarf-123?color=grey">Wool Scarf</a>
      <p>Colour: Grey</p><p>Size: One size</p><p>Arrives Tue, Mar 3</p>
      <span class="price">29,90 €</span>
      <select aria-label="Quantity"><option value="1">1</option><option value="3" selected>3</option></select>
      <a href="#">Remove</a></div>
  </li>
</ul>
<div class="saved-for-later"><h2>Saved for later</h2>
  <div><a href="/p/hat-9"><img src="https://cdn.example.test/hat.jpg" alt="Hat" /></a><a href="/p/hat-9">Hat</a><span>15,00 €</span></div>
</div>`

describe("any store", () => {
  it("knows a cart page by its path", () => {
    expect(readers.isCartPath(new URL("https://shop.test/cart"))).toBe(true)
    expect(readers.isCartPath(new URL("https://shop.test/checkout/basket/view"))).toBe(true)
    expect(readers.isCartPath(new URL("https://shop.test/en/shopping-bag"))).toBe(true)
    expect(readers.isCartPath(new URL("https://shop.test/handbags/leather-tote"))).toBe(false)
    expect(readers.isCartPath(new URL("https://shop.test/bags"))).toBe(false)
  })

  it("reads a table cart: unit price not the struck or line price, srcset, variants, skips related", () => {
    document.body.innerHTML = TABLE_CART
    document.head.innerHTML = '<meta property="og:site_name" content="Fernwood Supply" />'
    const cart = readers.readCart(document, new URL("https://www.fernwood.test/cart/"))!
    expect(cart.store).toBe("Fernwood Supply")
    expect(cart.storeKey).toBe("fernwood-test")
    expect(cart.currency).toBe("USD")
    expect(cart.subtotal).toBe(73.5)
    expect(cart.items.map((i) => i.name)).toEqual(["Linen Apron", "Oak Spoon"])
    expect(cart.items[0]).toMatchObject({
      productId: "linen-apron",
      url: "https://www.fernwood.test/product/linen-apron/",
      image: "https://www.fernwood.test/img/apron-900.jpg",
      price: 32,
      quantity: 2,
      variant: "Colour: Sage",
    })
  })

  it("reads a card cart: lazy picture, select quantity, decimal comma, skips saved for later", () => {
    document.head.innerHTML = ""
    document.body.innerHTML = CARD_CART
    const cart = readers.readCart(document, new URL("https://www.nordhem.test/shopping-bag"))!
    expect(cart.store).toBe("Nordhem")
    expect(cart.currency).toBe("EUR")
    expect(cart.items).toHaveLength(1)
    expect(cart.items[0]).toMatchObject({
      name: "Wool Scarf",
      productId: "wool-scarf-123",
      image: "https://cdn.example.test/scarf.jpg",
      price: 29.9,
      quantity: 3,
      variant: "Colour: Grey · Size: One size",
      delivery: "Arrives Tue, Mar 3",
    })
  })

  it("reads a Shopify cart's JSON", () => {
    document.head.innerHTML = '<meta property="og:site_name" content="Pinecone Goods" />'
    const loc = new URL("https://pinecone.test/en-gb/cart")
    expect(readers.shopifyCartUrl(loc)).toBe("https://pinecone.test/en-gb/cart.js")
    const cart = readers.readShopifyCart(
      {
        token: "t",
        currency: "GBP",
        items_subtotal_price: 4500,
        items: [
          {
            variant_id: 777,
            product_title: "Enamel Mug",
            url: "/products/enamel-mug?variant=777",
            image: "//cdn.shopify.test/mug.jpg",
            final_price: 1500,
            quantity: 3,
            options_with_values: [{ name: "Colour", value: "Cream" }],
          },
        ],
      },
      document,
      loc,
    )!
    expect(cart).toMatchObject({ store: "Pinecone Goods", storeKey: "pinecone-test", currency: "GBP", subtotal: 45 })
    expect(cart.items[0]).toMatchObject({
      productId: "777",
      name: "Enamel Mug",
      url: "https://pinecone.test/products/enamel-mug?variant=777",
      image: "https://cdn.shopify.test/mug.jpg",
      price: 15,
      quantity: 3,
      variant: "Colour: Cream",
    })
    expect(readers.readShopifyCart({ hello: 1 }, document, loc)).toBeNull()
  })

  it("reads prices in either decimal style", () => {
    expect(readers.priceNumber("$1,234.50")).toBe(1234.5)
    expect(readers.priceNumber("1.234,50 €")).toBe(1234.5)
    expect(readers.priceNumber("£9")).toBe(9)
  })
})
