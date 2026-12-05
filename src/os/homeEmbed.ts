import { createContext, useContext } from 'react';

// True inside a department home, where a department's overview is shown under
// the home's own hero: page headers and bands step aside so there is one title.
export const HomeEmbed = createContext(false);
export const useHomeEmbed = () => useContext(HomeEmbed);
