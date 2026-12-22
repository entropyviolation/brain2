"use client"

/**
 * components/Lists/list-content/CartRowParts.tsx — A cart row on the Default display
 *
 * Rows that came from a store cart (`isCartRow`, `lib/shopping-cart/cart.ts`)
 * draw the product picture in place of the orb, the size / colour and delivery
 * lines, price × quantity, and an Open key to the product page. A product that
 * left the cart reads "Left cart". `CartSummaryBar` sits above a cart list:
 * how many are in the cart and what they cost.
 */

import { ExternalLink } from "lucide-react"
import { SHOPPING_ATTR } from "@/lib/catalog-types"
import { CART_ATTR, cartSummary, formatCartMoney } from "@/lib/shopping-cart/cart"
import type { List, Task } from "@/lib/types"

function str(task: Task, id: string): string {
  const v = task.attributes?.[id]
  return typeof v === "string" ? v : ""
}


export function CartThumb({ task }: { task: Task }) {
  const src = str(task, CART_ATTR.image)
  return src ? (
    <img className="fm-cart-thumb" src={src} alt="" draggable={false} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
  ) : (
    <span className="fm-cart-thumb empty" aria-hidden />
  )
}

export function CartRowMeta({ task }: { task: Task }) {
  const variant = str(task, CART_ATTR.variant)
  const delivery = str(task, CART_ATTR.delivery)
  const price = task.attributes?.[SHOPPING_ATTR.price]
  const qty = task.attributes?.[SHOPPING_ATTR.quantity]
  const out = task.attributes?.[CART_ATTR.inCart] === false
  const bought = task.attributes?.[SHOPPING_ATTR.purchased] === true
  const n = typeof qty === "number" && qty > 1 ? qty : 1
  const money = (v: number) => formatCartMoney(v, str(task, CART_ATTR.currency) || "USD")
  return (
    <>
      {variant ? <span className="fm-read-snippet" title={variant}>{variant}</span> : null}
      {delivery && !out ? <span className="fm-read-when" title={delivery}>{delivery}</span> : null}
      {bought ? <span className="fm-attr-chip">Bought</span> : out ? <span className="fm-attr-chip">Left cart</span> : null}
      {typeof price === "number" ? (
        <span className="fm-cart-price" title={str(task, CART_ATTR.fullName)}>
          {n > 1 ? `${n} × ${money(price)}` : money(price)}
        </span>
      ) : null}
    </>
  )
}

export function CartOpenKey({ task }: { task: Task }) {
  const href = str(task, CART_ATTR.link)
  if (!href) return null
  return (
    <a
      className="fm-read-ig"
      href={href}
      target="_blank"
      rel="noreferrer"
      title="Open the product page"
      aria-label="Open the product page"
      data-testid="list-row-cart-open"
      draggable={false}
      onClick={(e) => e.stopPropagation()}
    >
      <ExternalLink aria-hidden />
    </a>
  )
}

export function CartSummaryBar({ list, tasks }: { list: List; tasks: readonly Task[] }) {
  const { count, total, currency } = cartSummary(tasks)
  const read = tasks
    .map((t) => str(t, CART_ATTR.readAt))
    .filter(Boolean)
    .sort()
    .pop()
  return (
    <div className="fm-cart-summary" data-testid="cart-summary">
      <span>
        {count} in cart · <b>{formatCartMoney(total, currency)}</b>
      </span>
      {read ? <span className="fm-cart-read">Read {new Date(read).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span> : null}
      <span className="fm-cart-read">{list.cartStore ? "Updates when you open the cart in Chrome" : ""}</span>
    </div>
  )
}
