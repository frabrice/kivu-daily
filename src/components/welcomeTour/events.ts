// Opens Mr. Kivu's welcome tour from anywhere (Mr. Kivu's panel uses it).
export const OPEN_TOUR_EVENT = 'mrkivu:tour';
export const openWelcomeTour = () => window.dispatchEvent(new Event(OPEN_TOUR_EVENT));
