import { useRef } from 'react';
import { initials } from '../lib/format.js';
import { useNearScreen } from '../hooks/useNearScreen.js';
import { useStudentPhoto } from '../hooks/useStudentPhoto.js';

// The learner's photo in the row's circle once it has loaded, else initials. Only a learner with a
// photo (version set) whose row is near the screen asks for it.
export default function LearnerAvatar({ name, studentId, version }) {
  const ref = useRef(null);
  const near = useNearScreen(version ? ref : null);
  const src = useStudentPhoto(studentId, near ? version : undefined);
  return (
    <span ref={ref} className="learner-avatar" aria-hidden="true">
      {src ? <img className="learner-avatar-img" src={src} alt="" /> : initials(name)}
    </span>
  );
}
