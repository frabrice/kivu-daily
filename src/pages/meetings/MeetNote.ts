import { TeamMeeting } from '../../lib/rooms';
import { whereText } from '../../lib/roomRules';
/** "At 15:00. Room 204." for the daily meeting on a home page. */
export const MeetNote = (m: TeamMeeting | null | undefined, rest = 'The numbers are ready') => (m ? `At ${m.moved ?? m.start}. ${whereText({ place: m.place, room: m.room, place_note: m.note })}. ${rest}` : rest);
