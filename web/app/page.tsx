import FirstCheck from "@/components/FirstCheck";
import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";
import type { Metadata } from "next";
import Logo from "@/components/Logo";
import { ModeLanding } from "@/components/Mode";
import { AUTH_ENABLED, DATA_SOURCE, SOURCES_URL } from "@/lib/config";
import { MODE_HINT, MODE_QUESTION } from "@/lib/mode";

export const metadata: Metadata = { title: "Vigil: see a tired stretch coming" };

const COLORS: Record<string, string> = { r: "#4c9f70", a: "#3b82c4", c: "#d9a441", f: "#c0504d", s: "#aab1bd" };

// An invented day for the picture at the top of the page. Not participant data.
const PREVIEW = [
  { who: "M", name: "Maya", cells: "sssssssrraarrccrraaccrrf", state: "Fatigued", key: "f" },
  { who: "D", name: "Dev", cells: "rsssssssrrraaccccrrarrrr", state: "Recovering", key: "c" },
  { who: "A", name: "Ana", cells: "ssssssrraarrrrraarrrrrss", state: "Rested", key: "r" },
  { who: "J", name: "Jo", cells: "rrsssssssrrrarrrraacrrrr", state: "Active", key: "a" },
];

const STATES = [
  { key: "r", label: "Rested", text: "HRV at or above your own average, heart rate at or below it." },
  { key: "a", label: "Active", text: "1,000 or more steps in the hour, or a heart rate at moderate exercise level with no steps." },
  { key: "c", label: "Recovering", text: "HRV down and heart rate up against your own averages." },
  { key: "f", label: "Fatigued", text: "The same low HRV and raised heart rate, past about 16 hours awake counting missed sleep, with predicted sleepiness of 7 of 9 or more." },
];

// What the product does, one line each.
const FEATURES = [
  { title: "What is likely next", text: "One sentence per person: the state now, when severe sleepiness is expected, and what to do." },
  { title: "Team board", text: "Everyone on one screen, sorted by who needs attention first." },
  { title: "Calendar check", text: "Flags a meeting or a drive that lands in a tired hour, before it happens." },
  { title: "Body signals", text: "Short sleep or a high resting heart rate, shown as worth checking. Never a diagnosis." },
  { title: "Ask about my day", text: "Plain-language answers that explain the numbers on the page." },
  { title: "Live band and iPhone app", text: "A worn band shows up within minutes, on the site and in the app." },
];

export default function Landing() {
  return (
    <div className="site">
      <header className="site-head">
        <Link href="/" className="brand brand-dark">
          <Logo />
          <span>Vigil</span>
        </Link>
        <nav className="site-nav" aria-label="Page sections">
          <a href="#choose">Choose your mode</a>
          <a href="#what">What it does</a>
          <a href="#science">The science</a>
        </nav>
        <div className="site-actions">
          <ThemeToggle className="theme-toggle-compact" />
          {AUTH_ENABLED ? (
            <>
              <Link href="/sign-in" className="btn btn-ghost">
                Sign in
              </Link>
              <Link href="/sign-up" className="btn btn-primary">
                Get started
              </Link>
            </>
          ) : (
            <Link href="/team" className="btn btn-primary">
              Open the sample team
            </Link>
          )}
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <p className="pill">Built on Sensor Bio band data</p>
            <h1>See a tired stretch coming.</h1>
            <p className="hero-sub">
              Vigil reads a Sensor Bio band and says who is Recovering or Fatigued now, who is heading for severe sleepiness in the next hours, and what to move. For
              the people you are responsible for, or just for you.
            </p>
            <p className="hero-cite">
              Lab studies saw attention lapses begin after about 16 hours awake.{" "}
              <a className="link" href={SOURCES_URL} target="_blank" rel="noreferrer">
                Van Dongen and others, 2003
              </a>
            </p>
            <div className="hero-cta">
              {AUTH_ENABLED ? (
                <Link href="/sign-up" className="btn btn-primary btn-lg">
                  Create your account
                </Link>
              ) : (
                <Link href="/team" className="btn btn-primary btn-lg">
                  Open the sample team
                </Link>
              )}
              <Link href="/me" className="btn btn-lg">
                See a personal map
              </Link>
              {AUTH_ENABLED && (
                <Link href="/team" className="btn btn-ghost btn-lg">
                  Sample team
                </Link>
              )}
            </div>
            <p className="hero-foot">
              {DATA_SOURCE === "real" ? "The sample team is real band data from hackathon participants, shown under aliases." : "The sample team here is invented data."}
            </p>
          </div>

          <div className="preview" aria-hidden="true">
            <div className="preview-bar">
              <span />
              <span />
              <span />
              <em>Illustration with invented people</em>
            </div>
            <div className="preview-body">
              {PREVIEW.map((p) => (
                <div key={p.who} className="preview-row">
                  <span className="avatar">{p.who}</span>
                  <span className="preview-name">{p.name}</span>
                  <span className="preview-cells">
                    {p.cells.split("").map((c, i) => (
                      <span key={i} style={{ background: COLORS[c] }} />
                    ))}
                  </span>
                  <span className="preview-state">
                    <span className="swatch" style={{ background: COLORS[p.key] }} />
                    {p.state}
                  </span>
                </div>
              ))}
              <div className="preview-legend">
                {STATES.map((s) => (
                  <span key={s.key}>
                    <span className="swatch" style={{ background: COLORS[s.key] }} />
                    {s.label}
                  </span>
                ))}
                <span>
                  <span className="swatch" style={{ background: COLORS.s }} />
                  Asleep
                </span>
              </div>
            </div>
          </div>
        </section>

        <section id="choose" className="choose">
          <h2>{MODE_QUESTION}</h2>
          <p className="choose-sub">{MODE_HINT}</p>
          <ModeLanding />
        </section>

        <section id="what" className="what">
          <h2>What it does</h2>
          <ul className="what-grid">
            {FEATURES.map((f) => (
              <li key={f.title}>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="science" className="science">
          <div>
            <h2>Every state has a published rule</h2>
            <p>Cut-offs come from sleep and heart-rate research, each listed with its source. Our own engineering choices are labelled as such.</p>
            <a className="btn" href={SOURCES_URL} target="_blank" rel="noreferrer">
              Read the sources
            </a>
            <p className="science-note">Vigil is not a medical device, and the states are not a validated fatigue measure.</p>
            <FirstCheck />
          </div>
          <ul className="state-cards">
            {STATES.map((s) => (
              <li key={s.key}>
                <span className="state-dot" style={{ background: COLORS[s.key] }} />
                <h3>{s.label}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="site-foot">
        <span className="brand brand-dark">
          <Logo size={22} />
          <span>Vigil</span>
        </span>
        <span>Built for Hack the Waveform. Sample data is shown under aliases.</span>
      </footer>
    </div>
  );
}
