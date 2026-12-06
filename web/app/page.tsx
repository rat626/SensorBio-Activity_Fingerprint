import Link from "next/link";
import type { Metadata } from "next";
import Logo from "@/components/Logo";
import { ModeLanding } from "@/components/Mode";
import { AUTH_ENABLED, DATA_SOURCE, SOURCES_URL } from "@/lib/config";
import { MODE_HINT, MODE_QUESTION } from "@/lib/mode";

export const metadata: Metadata = { title: "Fatigue Map: see fatigue before it shows" };

const COLORS: Record<string, string> = { r: "#4c9f70", a: "#3b82c4", c: "#d9a441", f: "#c0504d", s: "#aab1bd" };

// An invented day for the picture at the top of the page. Not participant data.
const PREVIEW = [
  { who: "M", name: "Maya", cells: "sssssssrraarrccrraaccrrf", state: "Fatigued", key: "f" },
  { who: "D", name: "Dev", cells: "rsssssssrrraaccccrrarrrr", state: "Recovering", key: "c" },
  { who: "A", name: "Ana", cells: "ssssssrraarrrrraarrrrrss", state: "Rested", key: "r" },
  { who: "J", name: "Jo", cells: "rrsssssssrrrarrrraacrrrr", state: "Active", key: "a" },
];

const STATES = [
  { key: "r", label: "Rested", text: "HRV at or above your own average and heart rate at or below it." },
  { key: "a", label: "Active", text: "A thousand or more steps in the hour: you are moving." },
  { key: "c", label: "Recovering", text: "HRV is down and heart rate is up against your own averages. Your body is under load." },
  { key: "f", label: "Fatigued", text: "Under load, time awake plus missed sleep has passed 15.84 hours, and a published sleepiness model predicts severe sleepiness." },
];

export default function Landing() {
  return (
    <div className="site">
      <header className="site-head">
        <Link href="/" className="brand brand-dark">
          <Logo />
          <span>Fatigue Map</span>
        </Link>
        <nav className="site-nav" aria-label="Page sections">
          <a href="#choose">Choose your mode</a>
          <a href="#teams">For teams</a>
          <a href="#personal">For you</a>
          <a href="#how">How it works</a>
          <a href="#science">The science</a>
        </nav>
        <div className="site-actions">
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
            <h1>See fatigue before it shows.</h1>
            <p className="hero-sub">
              Fatigue Map reads heart rate, HRV, steps and sleep from a Sensor Bio band and places every hour on a map of body states. Use it for a whole
              team, or just for yourself.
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
              {DATA_SOURCE === "real" ? "The sample team is real band data from Sensor Bio wearers, shown under aliases." : "The sample team here is invented data."}
            </p>
          </div>

          <div className="preview" aria-hidden="true">
            <div className="preview-bar">
              <span />
              <span />
              <span />
              <em>Team board · today</em>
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
          <p className="choose-sub">Pick one and the whole site reshapes around it: the menu, the home page and what each page shows. {MODE_HINT}</p>
          <ModeLanding />
        </section>

        <section className="split">
          <article id="teams" className="feature">
            <p className="feature-tag">For teams</p>
            <h2>One board for the whole crew</h2>
            <p>For managers, coaches and shift leads who need to know who can take the next load and who needs a break.</p>
            <ul>
              <li>Everyone, hour by hour, with the people under the most load at the top.</li>
              <li>A shared state map where each person is a dot that moves as their body changes.</li>
              <li>Replay any recorded day and watch a workout turn into recovery.</li>
              {AUTH_ENABLED && <li>Create a team, then invite people with a link or add them by email.</li>}
            </ul>
            <Link href="/team" className="btn">
              Open the sample team
            </Link>
          </article>
          <article id="personal" className="feature feature-alt">
            <p className="feature-tag">For you</p>
            <h2>Your own map, no team attached</h2>
            <p>For anyone who wants to know when they run out of steam, without sharing it with anybody.</p>
            <ul>
              <li>The state you are in right now, and how long you have been awake.</li>
              <li>The hours of the day when your body is most often under strain.</li>
              <li>Your fingerprint: the states you live in, and the ones you never reach.</li>
              <li>Drop in your calendar to spot meetings that land in your tired hours.</li>
            </ul>
            <Link href="/me" className="btn">
              See a personal map
            </Link>
          </article>
        </section>

        <section id="how" className="steps">
          <h2>How it works</h2>
          <ol>
            <li>
              <span className="step-n">1</span>
              <h3>Wear the band</h3>
              <p>A Sensor Bio band records heart rate, HRV, steps and sleep, and syncs every few minutes through its phone app.</p>
            </li>
            <li>
              <span className="step-n">2</span>
              <h3>{AUTH_ENABLED ? "Link your account" : "Readings arrive"}</h3>
              <p>
                {AUTH_ENABLED
                  ? "Sign up, then connect your Sensor Bio account. Fatigue Map can only read the data of the account you connect."
                  : "Each hour of readings is compared with that person's own averages, not with anyone else's."}
              </p>
            </li>
            <li>
              <span className="step-n">3</span>
              <h3>Read the map</h3>
              <p>Every hour lands on a circle of the state map. You see the state now, the day so far, and the pattern over the week.</p>
            </li>
          </ol>
        </section>

        <section id="science" className="science">
          <div>
            <h2>Four states, each with a published rule</h2>
            <p>
              The cut-offs come from sleep and heart-rate research, and every one is listed with its source. Where a number is our own engineering choice, the
              sources page says so.
            </p>
            <a className="btn" href={SOURCES_URL} target="_blank" rel="noreferrer">
              Read the sources
            </a>
            <p className="science-note">Fatigue Map is not a medical device, and the states are not a validated fatigue measure.</p>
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
          <span>Fatigue Map</span>
        </span>
        <span>Built for Hack the Waveform. Sample data is shown under aliases.</span>
      </footer>
    </div>
  );
}
