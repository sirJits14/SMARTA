// Printing one layer of the Parent App. While it is on, <html> carries `className` (the stylesheet hides
// everything else for print only then) and an @page rule is added, since @page cannot be scoped by a
// class. Returns a function that removes both, so printing any other page afterwards is untouched.
export function startPrinting(doc, className, pageRule) {
  const root = doc.documentElement;
  const style = doc.createElement('style');
  style.textContent = pageRule;
  doc.head.appendChild(style);
  root.classList.add(className);
  return () => { root.classList.remove(className); style.remove(); };
}
