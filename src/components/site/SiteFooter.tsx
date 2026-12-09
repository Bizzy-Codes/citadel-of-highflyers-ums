import { Link } from 'react-router-dom';
import { Mail, MapPin, MessageCircle, Phone, Sparkles, Video } from 'lucide-react';

export const WHATSAPP_LINK =
  "https://wa.me/2347064970003?text=Hello,%20I'm%20interested%20in%20enrolling%20my%20child%20at%20Citadel%20of%20Highflyers%20Int'l%20Academy.%20Could%20you%20provide%20more%20information%20on%20the%20admission%20process?";

const SiteFooter = () => (
  <footer className="cx-footer">
    <div className="cx-wrap cx-footer-grid">
      <div>
        <div className="cx-footer-brand">
          <img src="/logo.jpg" alt="" />
          <strong>Citadel of Highflyers Int'l Academy</strong>
        </div>
        <p className="cx-footer-tag">
          Foundation for Future Generals. Rock Haven opposite St. Murumba College, Jos, Nigeria.
        </p>
        <div className="cx-footer-social">
          <a
            href="https://www.youtube.com/@citadelofhighflyersintlaca7994"
            target="_blank"
            rel="noreferrer"
            aria-label="Our YouTube channel"
          >
            <Video size={22} />
          </a>
          <a
            href="https://www.instagram.com/princess_iwunna_321"
            target="_blank"
            rel="noreferrer"
            aria-label="Our Instagram"
          >
            <Sparkles size={22} />
          </a>
        </div>
      </div>

      <div>
        <h4>Our School</h4>
        <nav className="cx-footer-links" aria-label="Footer">
          <Link to="/founders">Founders</Link>
          <Link to="/admissions">Admissions</Link>
          <Link to="/gallery">Gallery</Link>
          <Link to="/fees">Fees</Link>
          <Link to="/login">Portal Dashboard</Link>
        </nav>
      </div>

      <div id="contact-section" style={{ scrollMarginTop: 120 }}>
        <h4>Get in Touch</h4>
        <p className="cx-footer-line">
          <MapPin size={18} /> Rock Haven, opposite St. Murumba College, Jos, Plateau State
        </p>
        <p className="cx-footer-line">
          <Phone size={18} /> <a href="tel:+2347064970003">+234 706 497 0003</a>
        </p>
        <p className="cx-footer-line">
          <Mail size={18} />{' '}
          <a href="mailto:citadelofhighflyersintlacademy@gmail.com">citadelofhighflyersintlacademy@gmail.com</a>
        </p>
        <a href={WHATSAPP_LINK} target="_blank" rel="noreferrer" className="cx-pill cx-pill--sun">
          <MessageCircle size={16} /> Chat with us on WhatsApp
        </a>
      </div>
    </div>
    <p className="cx-footer-bottom">
      &copy; {new Date().getFullYear()} Citadel of Highflyers Int'l Academy. Built for Future Generals.
    </p>
  </footer>
);

export default SiteFooter;
