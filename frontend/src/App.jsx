import { useState } from 'react'
import {
  Accessibility,
  ArrowRight,
  CircleDollarSign,
  HeartPulse,
  MapPin,
  Menu,
  Route,
  ShieldCheck,
  TriangleAlert,
  Users,
  X,
} from 'lucide-react'
import SystemWorkspace from './SystemWorkspace.jsx'
import './App.css'

function Brand({ inverse = false }) {
  return (
    <a className={`brand${inverse ? ' brand-inverse' : ''}`} href="#home" aria-label="SafeMove 360 home">
      <span className="brand-mark" aria-hidden="true">
        <Route size={21} strokeWidth={2.2} />
        <span />
      </span>
      <span className="brand-wordmark">SafeMove <b>360</b></span>
    </a>
  )
}

function SectionKicker({ children, light = false }) {
  return <p className={`section-kicker${light ? ' section-kicker-light' : ''}`}>{children}</p>
}

function App() {
  const [menuOpen, setMenuOpen] = useState(false)
  const closeMenu = () => setMenuOpen(false)

  return (
    <div className="app" id="home">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <div className="nav-shell">
          <Brand />
          <button
            className="menu-toggle"
            type="button"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={menuOpen}
            aria-controls="primary-navigation"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X size={23} /> : <Menu size={23} />}
          </button>
          <nav id="primary-navigation" className={`nav-links${menuOpen ? ' open' : ''}`} aria-label="Primary">
            <a href="#approach" onClick={closeMenu}>Our approach</a>
            <a href="#map-preview" onClick={closeMenu}>Report map</a>
            <a href="#dashboard" onClick={closeMenu}>Dashboard</a>
            <a href="#about" onClick={closeMenu}>About</a>
            <a href="#report" className="nav-report" onClick={closeMenu}>Report a hazard <ArrowRight size={15} /></a>
          </nav>
        </div>
      </header>

      <main id="main">
        <section className="hero-section" aria-labelledby="hero-title">
          <div className="hero-shell">
            <div className="hero-copy">
              <p className="hero-eyebrow"><span className="eyebrow-line" /> A PEOPLE-FIRST MOBILITY SYSTEM · THE GAMBIA</p>
              <h1 id="hero-title">Mobility<br />without <em>barriers.</em></h1>
              <p className="hero-lede">Record community road concerns, compare journey options, estimate fares and keep local mobility information in one place. Built to make safer, more inclusive decisions easier.</p>
              <div className="hero-actions">
                <a className="button button-light" href="#map-preview">Open the mobility desk <ArrowRight size={17} /></a>
                <a className="text-button" href="#report"><span className="text-button-icon"><TriangleAlert size={17} /></span> Record a road concern</a>
              </div>
              <div className="hero-trust">
                <span className="trust-mark"><ShieldCheck size={17} /></span>
                <p><strong>Connected to a local database.</strong><span>Community reports stay unverified until reviewed.</span></p>
              </div>
            </div>
            <div className="hero-art" aria-label="Illustrative map and journey information preview">
              <div className="hero-art-heading"><span>SAFEMOVE 360 · LOCAL WORKSPACE</span><span className="art-status">OPEN DATA MAP</span></div>
              <div className="hero-map">
                <svg viewBox="0 0 520 470" role="img" aria-label="Illustrative coastal map of the Greater Banjul area; open the live map below for real OpenStreetMap tiles" preserveAspectRatio="xMidYMid slice">
                  <path className="hero-water" d="M0 0h520v125c-77 4-110-24-172-11-55 12-84 47-153 27S94 101 0 151Z" />
                  <path className="hero-roads" d="M-15 343c86-68 139-35 211-113s109-53 164-12 104-16 177-113M30 15c59 92 126 86 135 176s29 90 101 124 102 66 114 155M-10 223c75-21 133 5 192 43s98 48 159 22 107-20 191 6M268-15c-10 74 14 112 83 145s98 55 96 138 12 99 90 142" />
                  <circle className="hero-route-point" cx="91" cy="316" r="10" />
                  <circle className="hero-route-point destination" cx="451" cy="149" r="10" />
                  <text className="hero-map-place" x="125" y="180">Banjul</text>
                  <text className="hero-map-place" x="343" y="329">Serekunda</text>
                </svg>
                <div className="hero-map-note"><MapPin size={14} /><span>Greater Banjul · schematic preview</span></div>
              </div>
              <div className="hero-stat-row">
                <div><span className="hero-stat-icon"><ShieldCheck size={16} /></span><span><b>SafeRoad</b><small>Persistent reports</small></span></div>
                <div><span className="hero-stat-icon"><Accessibility size={16} /></span><span><b>AccessRoute</b><small>Known unknowns</small></span></div>
                <div><span className="hero-stat-icon"><CircleDollarSign size={16} /></span><span><b>FairFare</b><small>Entered estimates</small></span></div>
              </div>
              <div className="hero-art-foot"><span><i /> LIVE MAP BELOW</span><span>Reports stay unverified</span></div>
              <span className="hero-orbit orbit-one" /><span className="hero-orbit orbit-two" />
            </div>
            <div className="hero-index" aria-hidden="true">01 <span>—</span> 04</div>
          </div>
        </section>

        <section className="pillar-strip" id="approach" aria-labelledby="pillars-title">
          <div className="pillar-intro">
            <SectionKicker>THE JOURNEY, RECONSIDERED</SectionKicker>
            <h2 id="pillars-title">Four things every journey deserves.</h2>
          </div>
          <div className="pillar-items">
            <article><span className="pillar-number">01</span><ShieldCheck size={21} /><h3>Safety</h3><p>Make road concerns easier to see.</p></article>
            <article><span className="pillar-number">02</span><Accessibility size={21} /><h3>Accessibility</h3><p>Make unknowns visible, not assumed.</p></article>
            <article><span className="pillar-number">03</span><CircleDollarSign size={21} /><h3>Affordability</h3><p>Compare costs using rates you provide.</p></article>
            <article><span className="pillar-number">04</span><Users size={21} /><h3>Connectivity</h3><p>Keep local requests organized.</p></article>
          </div>
        </section>

        <SystemWorkspace />

        <section className="impact-section" aria-labelledby="impact-title">
          <div className="content-shell impact-layout">
            <div className="impact-heading">
              <SectionKicker>WHY IT MATTERS</SectionKicker>
              <h2 id="impact-title">A better journey<br />opens more doors.</h2>
              <p>SafeMove 360 is designed to help communities understand mobility barriers and make informed decisions, with access to everyday essentials in view.</p>
              <div className="sdg-note"><span className="sdg-icon"><HeartPulse size={22} /></span><span><b>SDG 3 · Good Health and Well-being</b><small>Project alignment—not a measured result.</small></span></div>
            </div>
            <div className="impact-content">
              <h3>What the system can support</h3>
              <ul>
                <li><span><ShieldCheck size={15} /></span>Persist road concerns for local follow-up</li>
                <li><span><Accessibility size={15} /></span>Compare known factors without hiding unknowns</li>
                <li><span><CircleDollarSign size={15} /></span>Calculate costs from user-entered estimates</li>
                <li><span><Route size={15} /></span>Keep community requests and dashboard counts together</li>
              </ul>
              <p>Saving a record is not proof of verification or real-world impact. Outcomes need independent review and measurement with communities over time.</p>
            </div>
          </div>
        </section>

        <section className="closing-section" id="about" aria-labelledby="closing-title">
          <div className="closing-shell">
            <div className="closing-topline"><span>SAFEMOVE 360 · THE GAMBIA</span><ArrowRight size={22} /></div>
            <h2 id="closing-title">Engineering mobility<br /><em>without barriers.</em></h2>
            <div className="closing-bottom">
              <p>A locally run mobility information system combining community input, transparent decision support, and honest data limitations. Better journeys begin with useful information and responsible action.</p>
              <a className="button button-light" href="#map-preview">Open SafeMove 360 <ArrowRight size={17} /></a>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="content-shell">
          <div className="footer-main">
            <div className="footer-brand-block">
              <Brand inverse />
              <p>Engineering Mobility<br />Without Barriers.</p>
            </div>
            <div className="footer-links">
              <a href="#approach">Our approach</a>
              <a href="#map-preview">Road reports</a>
              <a href="#routes">Journey comparison</a>
              <a href="#dashboard">Local dashboard</a>
            </div>
            <div className="footer-contact">
              <span>LOCAL SERVICE</span>
              <p>SQLite database on this computer.</p>
              <small>Do not expose this unauthenticated build to the public internet.</small>
            </div>
          </div>
          <div className="footer-legal">
            <span>SafeMove 360 · Local deployment</span>
            <span>Community reports are unverified · No emergency dispatch</span>
            <a href="#home">Back to top ↑</a>
          </div>
        </div>
      </footer>
    </div>
  )
}

export default App
