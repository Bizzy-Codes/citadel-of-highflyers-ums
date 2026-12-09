import { ACTIVE_DESIGN, DESIGNS } from './designs';
// Both stylesheets stay loaded for every design: the login page and other
// public pages share classes defined in them, so they must never be dropped.
import './Home.css';
import './Gallery.css';

// The public homepage renders whichever preset ACTIVE_DESIGN selects.
// See designs/index.ts to switch presets or add new ones.
const Home = () => {
  const Design = DESIGNS[ACTIVE_DESIGN];
  return <Design />;
};

export default Home;
