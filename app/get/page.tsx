/**
 * app/get/page.tsx — `/get`, the hub's download page
 *
 * Public: `AuthGate` lets this path through without a session, so a friend
 * can download the app before they have an account. Content and behavior:
 * `components/Get/GetPage.tsx`.
 */
import { GetPage } from "@/components/Get/GetPage"

export const metadata = { title: "Get BRAIN2" }

export default function Page() {
  return <GetPage />
}
