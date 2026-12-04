import { useEffect, useState } from 'react';
import { auth, callable } from '../firebase.js';
import { createLimiter, createPhotoCache } from '../lib/studentPhoto.js';

// A class list can ask for many photos at once: at most four requests run together.
const limit = createLimiter(4);
const photos = createPhotoCache((studentId) => limit(() => callable('getStudentPhotoFn')({ studentId })).then((result) => result.data));
// Sign-out and account changes: the next account must not see these photos.
export const forgetStudentPhotos = photos.clear;

// The learner's photo as a data URL, or '' (none asked for, loading or refused).
// No version, no request.
export function useStudentPhoto(studentId, version) {
  const key = studentId && version ? `${auth.currentUser?.uid || ''}:${studentId}:${version}` : '';
  const [loaded, setLoaded] = useState({ key: '', src: '' });
  useEffect(() => {
    if (!key) return undefined;
    let current = true;
    photos.load(studentId, version).then((src) => { if (current) setLoaded({ key, src }); }, () => {});
    return () => { current = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // Only the answer for what is asked now: never the previous learner's picture.
  return key && loaded.key === key ? loaded.src : '';
}
