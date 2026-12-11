import { HomeAccount, HomeStatus } from "@/components/home-account"
import { HomeToday } from "@/components/home-today"

// The home page: the name, the play button or the running timer, today's total, the app's pages,
// and whether this browser is signed in, as whom. It reads nothing per visitor on the server, so
// it's prerendered and served as it is, and the proxy leaves it alone; the browser fills in the
// rest from its own session and records.
export default function HomePage() {
  return (
    <>
      <HomeAccount />
      <main className="home">
        <hgroup className="home-title">
          <h1 className="home-name">contatempo</h1>
          <p className="home-tagline">A simple time tracker.</p>
        </hgroup>
        <HomeToday />
        <HomeStatus />
      </main>
    </>
  )
}
