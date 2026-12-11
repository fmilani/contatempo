import { HomeAccount, HomeStatus } from "@/components/home-account"
import { PlayButton } from "@/components/play-button"

// The home page: the name, a play button, and whether this browser is signed in, as whom. It
// reads nothing per visitor on the server, so it's prerendered and served as it is, and the proxy
// leaves it alone; the browser fills in the account from its own session cookie.
export default function HomePage() {
  return (
    <>
      <HomeAccount />
      <main className="home">
        <h1 className="home-name">contatempo</h1>
        <PlayButton />
        <HomeStatus />
      </main>
    </>
  )
}
