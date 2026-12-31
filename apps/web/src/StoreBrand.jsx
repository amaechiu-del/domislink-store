// Keep the existing Webstore wordmark until Branding Central publishes
// an approved, pinned asset release. Use one presentation in every surface.
export default function StoreBrand({href='/',footer=false}){
  return <a href={href} className={'wordmark'+(footer?' footer-wordmark':'')} aria-label="DomisLink Webstore home">
    <span className="brand-symbol" aria-hidden="true">d</span>
    <span>domislink<span className="wordmark-period">.</span></span>
  </a>
}
