// Held-out screens, written after the engine freeze (docs/PREREG.md). Not used for development.
import { frame, text, rect } from '../design-kit.mjs';
import { C } from './specs.mjs';

const T = (name, t, size, lh, weight, color, extra = {}) => text({ name, text: t, size, lh, weight, color, ...extra });

const input = (name, value, color = C.placeholder) =>
  frame({ name, layout: 'H', w: 'fill', h: 40, padding: [0, 12, 0, 12], align: 'center', fill: C.surface, stroke: { color: C.border, width: 1 }, radius: 4 }, [T(`${name} text`, value, 14, 20, 400, color)]);
const field = (label, value, color, w = 'fill') => frame({ name: `${label} field`, layout: 'V', w, gap: 6 }, [T(`${label} label`, label, 13, 20, 500, C.text), input(`${label} input`, value, color)]);
const line = (name, left, right, strong = false) =>
  frame({ name, layout: 'H', w: 'fill', justify: 'space-between', align: 'center' }, [
    T(`${name} label`, left, strong ? 16 : 14, strong ? 24 : 20, strong ? 600 : 400, strong ? C.text : C.subtle),
    T(`${name} amount`, right, strong ? 16 : 14, strong ? 24 : 20, strong ? 700 : 500, C.text),
  ]);

export function checkout() {
  return frame({ name: 'Checkout', layout: 'NONE', w: 960, h: 800, fill: C.bg }, [
    frame({ name: 'Form column', layout: 'V', x: 64, y: 48, w: 520, gap: 20 }, [
      T('Page title', 'Checkout', 28, 36, 700, C.text),
      T('Contact heading', 'Contact', 16, 24, 600, C.text),
      field('Full name', 'Priya Raman', C.text),
      field('Email', 'priya@example.com', C.text),
      T('Delivery heading', 'Delivery', 16, 24, 600, C.text),
      field('Street address', 'House number and street'),
      frame({ name: 'City row', layout: 'H', w: 'fill', gap: 16 }, [field('City', 'Bengaluru', C.text), field('Postcode', '560001', C.text)]),
      frame({ name: 'Pay button', layout: 'H', w: 'fill', h: 44, justify: 'center', align: 'center', fill: C.primary, radius: 6 }, [T('Pay label', 'Pay $48.00', 15, 20, 600, C.onPrimary)]),
    ]),
    frame({ name: 'Summary card', layout: 'V', x: 616, y: 104, w: 280, padding: 20, gap: 12, fill: C.surface, stroke: { color: C.border, width: 1 }, radius: 8 }, [
      T('Summary title', 'Order summary', 16, 24, 600, C.text),
      line('Notebooks', 'Notebook × 2', '$24.00'),
      line('Pens', 'Pen set', '$16.00'),
      line('Shipping', 'Shipping', '$8.00'),
      rect({ name: 'Summary divider', w: 'fill', h: 1, fill: C.border }),
      line('Total', 'Total', '$48.00', true),
      frame({ name: 'Returns badge', layout: 'H', padding: [2, 6, 2, 6], fill: '#DCFFF1', radius: 4 }, [T('Returns text', 'Free returns', 12, 16, 600, '#216E4E')]),
    ]),
  ]);
}

const tab = (label, selected) =>
  frame({ name: `${label} tab`, layout: 'V', gap: 6 }, [
    T(`${label} tab text`, label, 14, 20, selected ? 600 : 500, selected ? C.primary : C.subtle),
    ...(selected ? [rect({ name: 'Tab underline', w: 'fill', h: 2, fill: C.primary })] : []),
  ]);

const note = (name, action, snippet, time, unread, avatarColor) =>
  frame({ name: `${name} row`, layout: 'H', w: 'fill', padding: 16, gap: 12, align: 'start' }, [
    frame({ name: 'Avatar', layout: 'NONE', w: 32, h: 32 }, [{ type: 'ELLIPSE', name: 'Avatar circle', x: 0, y: 0, w: 32, h: 32, fill: avatarColor }]),
    frame({ name: 'Note body', layout: 'V', w: 'fill', gap: 4 }, [
      frame({ name: 'Note heading', layout: 'H', gap: 6, align: 'center' }, [T('Note name', name, 14, 20, 600, C.text), T('Note action', action, 14, 20, 400, C.subtle)]),
      T('Note snippet', snippet, 14, 20, 400, C.text, { w: 'fill' }),
      T('Note time', time, 12, 16, 400, C.subtle),
    ]),
    ...(unread ? [rect({ name: 'Unread dot', w: 8, h: 8, fill: C.primary, radius: 4 })] : []),
  ]);

export function inbox() {
  return frame({ name: 'Inbox', layout: 'NONE', w: 960, h: 720, fill: C.bg }, [
    frame({ name: 'Inbox header', layout: 'H', x: 64, y: 40, w: 832, justify: 'space-between', align: 'center' }, [
      T('Inbox title', 'Inbox', 24, 32, 600, C.text),
      T('Mark all', 'Mark all as read', 14, 20, 500, C.primary),
    ]),
    frame({ name: 'Tabs', layout: 'H', x: 64, y: 92, w: 832, gap: 24 }, [tab('All', true), tab('Mentions', false), tab('Assigned', false)]),
    rect({ name: 'Tabs divider', x: 64, y: 120, w: 832, h: 1, fill: C.border }),
    frame({ name: 'Notes', layout: 'V', x: 64, y: 141, w: 832, fill: C.surface, stroke: { color: C.border, width: 1 }, radius: 8 }, [
      note('Meera Iyer', 'mentioned you', 'Can you check the spacing on the new pricing cards before Friday?', '2 min ago', true, '#6E5DC6'),
      rect({ name: 'Note divider', w: 'fill', h: 1, fill: C.border }),
      note('Arjun Rao', 'assigned you ATL-214', 'Fix the button height on the settings page so it matches the design system.', '1 hour ago', true, '#1D7AFC'),
      rect({ name: 'Note divider', w: 'fill', h: 1, fill: C.border }),
      note('Sara Khan', 'commented', 'Looks good to me. Shipping it after the review.', 'Yesterday', false, '#22A06B'),
    ]),
  ]);
}

export const HELDOUT = { checkout, inbox };

// ---- v2 fresh held-out screen (written after docs/PREREG-v2.md) ----
const stat = (label, value) => frame({ name: `${label} stat`, layout: 'V', gap: 2, align: 'center' }, [T(`${label} value`, value, 20, 28, 700, C.text), T(`${label} label`, label, 12, 16, 500, C.subtle)]);
const chip = (label) => frame({ name: `${label} chip`, layout: 'H', padding: [4, 10, 4, 10], fill: C.neutral, radius: 12 }, [T(`${label} chip text`, label, 12, 16, 500, C.text)]);
const kv = (k, v) => frame({ name: `${k} row`, layout: 'H', w: 'fill', justify: 'space-between' }, [T(`${k} key`, k, 14, 20, 400, C.subtle), T(`${k} value`, v, 14, 20, 500, C.text)]);

export function profile() {
  return frame({ name: 'Profile', layout: 'NONE', w: 960, h: 720, fill: C.bg }, [
    frame({ name: 'Profile card', layout: 'V', x: 280, y: 56, w: 400, padding: [32, 28, 28, 28], gap: 20, align: 'center', fill: C.surface, stroke: { color: C.border, width: 1 }, radius: 16 }, [
      rect({ name: 'Avatar photo', w: 72, h: 72, fill: '#8F7EE7', radius: 36 }),
      frame({ name: 'Identity', layout: 'V', gap: 4, align: 'center' }, [T('Person name', 'Kavya Menon', 20, 28, 600, C.text), T('Person role', 'Product designer · Design Systems', 14, 20, 400, C.subtle)]),
      frame({ name: 'Stats', layout: 'H', w: 'fill', justify: 'space-between', padding: [0, 24, 0, 24] }, [stat('Reviews', '128'), stat('Shipped', '42'), stat('Accepted', '96%')]),
      rect({ name: 'Profile divider', w: 'fill', h: 1, fill: C.border }),
      frame({ name: 'Chips', layout: 'H', gap: 8 }, [chip('Figma'), chip('Accessibility'), chip('Tokens')]),
      frame({ name: 'Details', layout: 'V', w: 'fill', gap: 10 }, [kv('Team', 'Platform UI'), kv('Location', 'Bengaluru'), kv('Joined', 'March 2024')]),
      frame({ name: 'Profile actions', layout: 'H', w: 'fill', gap: 12 }, [
        frame({ name: 'Message button', layout: 'H', w: 'fill', h: 40, justify: 'center', align: 'center', fill: C.surface, stroke: { color: C.border, width: 1 }, radius: 6 }, [T('Message label', 'Message', 14, 20, 600, C.text)]),
        frame({ name: 'Follow button', layout: 'H', w: 'fill', h: 40, justify: 'center', align: 'center', fill: C.primary, radius: 6 }, [T('Follow label', 'Follow', 14, 20, 600, C.onPrimary)]),
      ]),
    ]),
  ]);
}
HELDOUT.profile = profile;
