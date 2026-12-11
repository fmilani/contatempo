// At the very bottom of every page, below the first screen: the page above it fills at least the
// screen's height, so this is only seen by scrolling.
function SiteFooter() {
  return (
    <footer className="site-footer">
      Made with{" "}
      <span role="img" aria-label="love">
        ♥️
      </span>{" "}
      by{" "}
      <a href="https://www.felipem.co" target="_blank" rel="noopener">
        felipemco
      </a>
    </footer>
  )
}

export { SiteFooter }
