// What Mr. Kivu teaches a new Call Center agent. The right answers are also
// kept in the database (finish_tour), which decides who passed.
export type QuizKey = 'shift' | 'call' | 'handover' | 'promise' | 'money';
export type PartKey = 'welcome' | 'shift' | 'call' | 'handover' | 'score' | 'meeting' | 'never' | 'help' | 'quiz' | 'role';
export const PARTS: PartKey[] = ['welcome', 'shift', 'call', 'handover', 'score', 'meeting', 'never', 'help', 'quiz', 'role'];
export const PART_NAME: Record<PartKey, string> = {
  welcome: 'Your role', shift: 'Your shift', call: 'Saving a call', handover: 'Handing over', score: 'Your score', meeting: 'Your meetings', never: 'Money talk', help: 'Help', quiz: 'Five questions', role: 'Ready',
};
export const QUIZ: { key: QuizKey; part: PartKey; ask: string; options: Record<'a' | 'b' | 'c', string> }[] = [
  { key: 'shift', part: 'shift', ask: 'Your shift begins at 07:00. When do you press "Start my shift"?', options: {
    a: 'On the moto, on my way in', b: 'At the computer, by 07:00', c: 'After the first call, when I have time' } },
  { key: 'call', part: 'call', ask: 'A client calls for 20 seconds and you solve it at once. Do you save the call?', options: {
    a: 'No, it is already solved', b: 'Only if the client was unhappy', c: 'Yes, before I take the next call' } },
  { key: 'handover', part: 'handover', ask: 'Your shift ends and one client still waits for an answer. What do you do?', options: {
    a: 'Write who waits, for what, and the next step in the handover', b: 'Leave it, the next agent will see it', c: 'Tell a colleague on WhatsApp' } },
  { key: 'promise', part: 'meeting', ask: 'You promised something in your weekly meeting. What happens next?', options: {
    a: 'Nothing, it is only talk', b: 'Your head does it for you', c: 'It becomes a task with a date, and comes back at the next meeting' } },
  { key: 'money', part: 'never', ask: 'A driver asks you to let them pay their deposit later. What do you say?', options: {
    a: 'Yes, pay tomorrow', b: 'Placide decides that. I pass it on now', c: 'No, or we take the car' } },
];
