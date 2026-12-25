import React from 'react';
import { contact, originalCalculator } from '../data/about';
import './about.css';

function Credits() {
  const { url, contributors } = originalCalculator;
  const names = contributors.map(name => name.trim()).filter(Boolean);
  const title = 'original Google Sheets calculator';
  return (
    <section aria-labelledby="credits-heading">
      <h2 id="credits-heading">Credits</h2>
      <p>
        This site builds on the {url ? <a href={url}>{title}</a> : title}.
      </p>
      <h3>Spreadsheet contributors</h3>
      {names.length > 0 && (
        <ul className="about-credits">
          {names.map((name, index) => <li key={index}>{name}</li>)}
        </ul>
      )}
    </section>
  );
}

function Contact() {
  return (
    <section className="about-contact" aria-labelledby="contact-heading">
      <h2 id="contact-heading">Contact</h2>
      <dl>
        <div><dt>Username</dt><dd>{contact.username}</dd></div>
        <div>
          <dt>Email</dt>
          <dd>{contact.email && <a href={'mailto:' + contact.email}>{contact.email}</a>}</dd>
        </div>
        <div><dt>Discord</dt><dd>{contact.discord}</dd></div>
      </dl>
    </section>
  );
}

export default function AboutPage() {
  return (
    <article className="about-page">
      <header>
        <h1>About the calculator</h1>
        <p>Compare your army’s estimated DPS with the damage needed to clear a wave in Lottery Defense. Try different units, jewels, and SP upgrades to see how they change your build.</p>
      </header>
      <div className="about-columns">
        <div className="about-copy">
          <section>
            <h2>Reading the results</h2>
            <p>At 100% coverage, your estimated DPS matches the wave’s requirement. A clear still depends on how often your units can attack, how enemies group up, and when abilities fire.</p>
          </section>
          <section>
            <h2>AI assistance</h2>
            <p>AI tools helped research game mechanics, work through damage calculations, and design the website layout. Some assumptions may be wrong, especially after a map update.</p>
          </section>
          <Credits />
        </div>
        <Contact />
      </div>
    </article>
  );
}
