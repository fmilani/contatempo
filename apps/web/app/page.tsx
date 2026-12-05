import { PlayButton } from "@/components/play-button"

// The home page: the name and a play button. It reads nothing per visitor, so it's prerendered
// and served as it is, and the proxy leaves it alone.
export default function HomePage() {
  return (
    <main className="home">
      <h1 className="home-name">contatempo</h1>
      <PlayButton />
    </main>
  )
}
