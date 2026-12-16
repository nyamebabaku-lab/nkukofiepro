// Links to the public Privacy Policy and Terms (public/privacy, public/terms; details in public/legal/operator.js).
import { SITE } from '../config';

export default function LegalLinks({ className = '', prefix }) {
  return (
    <p className={`text-xs ${className}`}>
      {prefix}
      <a href={`${SITE}privacy/`} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">Privacy Policy</a>
      {' · '}
      <a href={`${SITE}terms/`} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">Terms of Service</a>
    </p>
  );
}
