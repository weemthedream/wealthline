// The last health save still on its way, so Overview can wait for it and never
// shows a score from before the tap you just made.
let last = Promise.resolve();
export const trackSave = (work) => {
  last = Promise.allSettled([last, work]);
};
export const savesSettled = () => last;
