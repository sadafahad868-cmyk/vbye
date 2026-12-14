import { Link } from 'react-router-dom';
import { Icon } from '../../shared/components/Icons';
import StreakList from './StreakList';

export default function StreakCircle() {
  return (
    <section className="card streak-card" aria-label="Your Streak circle">
      <div className="row"><h2 className="grow">Your Streak circle</h2><Link to="/streaks" className="see-all">See all <Icon name="chevron" size={14} /></Link></div>
      <StreakList limit={3} />
    </section>
  );
}
