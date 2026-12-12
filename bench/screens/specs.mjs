// Design specs for the three sample screens. These are the "Figma" side.
// The HTML builds in this folder were written by hand from the same numbers, with their own structure.
import { frame, text, rect } from '../design-kit.mjs';

export const C = {
  bg: '#F7F8FA',
  surface: '#FFFFFF',
  text: '#172B4D',
  subtle: '#44546F',
  placeholder: '#626F86',
  border: '#DCDFE4',
  primary: '#0C66E4',
  onPrimary: '#FFFFFF',
  neutral: '#F1F2F4',
  selectedBg: '#E9F2FF',
  success: '#22A06B',
};

const T = (name, t, size, lh, weight, color, extra = {}) => text({ name, text: t, size, lh, weight, color, ...extra });

const input = (name, placeholder, color = C.placeholder) =>
  frame({ name, layout: 'H', w: 'fill', h: 40, padding: [0, 12, 0, 12], align: 'center', fill: C.surface, stroke: { color: C.border, width: 1 }, radius: 4 }, [
    T(`${name} text`, placeholder, 14, 20, 400, color),
  ]);

const field = (label, placeholder, color) =>
  frame({ name: `${label} field`, layout: 'V', w: 'fill', gap: 8 }, [T(`${label} label`, label, 14, 20, 500, C.text), input(`${label} input`, placeholder, color)]);

const button = (name, label, primary, w = 'fill') =>
  frame({ name, layout: 'H', w, h: 40, padding: [0, 16, 0, 16], justify: 'center', align: 'center', fill: primary ? C.primary : C.neutral, radius: 4 }, [
    T(`${name} label`, label, 14, 20, 600, primary ? C.onPrimary : C.text),
  ]);

export function signIn() {
  return frame({ name: 'Sign in', layout: 'NONE', w: 960, h: 720, fill: C.bg }, [
    frame({ name: 'Card', layout: 'V', x: 280, y: 96, w: 400, padding: 32, gap: 24, fill: C.surface, stroke: { color: C.border, width: 1 }, radius: 12 }, [
      frame({ name: 'Header', layout: 'V', w: 'fill', gap: 8 }, [
        T('Title', 'Sign in to Atlas', 24, 32, 600, C.text, { w: 'fill' }),
        T('Subtitle', 'Use your work email to continue.', 14, 20, 400, C.subtle, { w: 'fill' }),
      ]),
      field('Email', 'name@company.com'),
      field('Password', 'Enter your password'),
      frame({ name: 'Options', layout: 'H', w: 'fill', justify: 'space-between', align: 'center' }, [
        T('Remember', 'Keep me signed in', 14, 20, 400, C.subtle),
        T('Forgot link', 'Forgot password?', 14, 20, 500, C.primary),
      ]),
      button('Continue button', 'Continue', true),
      rect({ name: 'Divider', w: 'fill', h: 1, fill: C.border }),
      T('Footer', 'New to Atlas? Create an account', 14, 20, 400, C.subtle, { w: 'fill', align: 'center' }),
    ]),
  ]);
}

const feature = (label) =>
  frame({ name: `Feature ${label}`, layout: 'H', w: 'fill', gap: 8, align: 'center' }, [
    rect({ name: 'Bullet', w: 8, h: 8, fill: C.success, radius: 2 }),
    T('Feature text', label, 14, 20, 400, C.text),
  ]);

const plan = (name, price, desc, features, highlighted) =>
  frame(
    {
      name: `${name} plan`,
      layout: 'V',
      w: 280,
      padding: 24,
      gap: 16,
      fill: C.surface,
      stroke: highlighted ? { color: C.primary, width: 2 } : { color: C.border, width: 1 },
      radius: 12,
    },
    [
      ...(highlighted
        ? [frame({ name: 'Badge', layout: 'H', padding: [4, 8, 4, 8], fill: C.selectedBg, radius: 12 }, [T('Badge text', 'Most popular', 12, 16, 600, C.primary)])]
        : []),
      T('Plan name', name, 16, 24, 600, C.text),
      frame({ name: 'Price row', layout: 'H', gap: 4, align: 'end' }, [T('Price', price, 32, 40, 700, C.text), T('Period', '/ month', 14, 20, 400, C.subtle)]),
      T('Plan description', desc, 14, 20, 400, C.subtle, { w: 'fill' }),
      rect({ name: 'Divider', w: 'fill', h: 1, fill: C.border }),
      frame({ name: 'Features', layout: 'V', w: 'fill', gap: 8 }, features.map(feature)),
      button(`${name} button`, highlighted ? 'Start free trial' : 'Choose plan', highlighted),
    ],
  );

export function pricing() {
  return frame({ name: 'Pricing', layout: 'NONE', w: 960, h: 760, fill: C.bg }, [
    frame({ name: 'Heading', layout: 'V', x: 0, y: 64, w: 960, gap: 8 }, [
      T('Heading title', 'Choose your plan', 32, 40, 700, C.text, { w: 'fill', align: 'center' }),
      T('Heading subtitle', 'Simple pricing for growing teams.', 16, 24, 400, C.subtle, { w: 'fill', align: 'center' }),
    ]),
    frame({ name: 'Plans', layout: 'H', x: 36, y: 192, w: 888, gap: 24, align: 'start' }, [
      plan('Starter', '$12', 'For small teams getting started with planning.', ['Up to 10 users', '2 GB storage', 'Email support'], false),
      plan('Growth', '$29', 'For teams that ship every week and need more control.', ['Up to 100 users', '250 GB storage', 'Priority support'], true),
      plan('Scale', '$59', 'For organisations with many teams and strict needs.', ['Unlimited users', 'Unlimited storage', 'Dedicated manager'], false),
    ]),
  ]);
}

const toggle = (on) =>
  frame({ name: on ? 'Toggle on' : 'Toggle off', layout: 'H', w: 36, h: 20, padding: 2, justify: on ? 'end' : 'start', fill: on ? C.primary : C.border, radius: 10 }, [
    rect({ name: 'Knob', w: 16, h: 16, fill: C.surface, radius: 8 }),
  ]);

const settingRow = (title, desc, on) =>
  frame({ name: `${title} row`, layout: 'H', w: 'fill', padding: [16, 0, 16, 0], justify: 'space-between', align: 'center' }, [
    frame({ name: 'Row text', layout: 'V', gap: 2 }, [T('Row title', title, 14, 20, 500, C.text), T('Row description', desc, 12, 16, 400, C.subtle)]),
    toggle(on),
  ]);

export function settings() {
  return frame({ name: 'Settings', layout: 'NONE', w: 960, h: 720, fill: C.bg }, [
    frame({ name: 'Page header', layout: 'V', x: 64, y: 48, w: 832, gap: 4 }, [
      T('Page title', 'Notification settings', 24, 32, 600, C.text, { w: 'fill' }),
      T('Page description', 'Choose what Atlas tells you about, and where.', 14, 20, 400, C.subtle, { w: 'fill' }),
    ]),
    frame({ name: 'Panel', layout: 'V', x: 64, y: 140, w: 832, padding: [8, 24, 8, 24], fill: C.surface, stroke: { color: C.border, width: 1 }, radius: 8 }, [
      settingRow('Email notifications', 'Get a summary of activity every day.', true),
      rect({ name: 'Divider', w: 'fill', h: 1, fill: C.border }),
      settingRow('Mentions', 'Notify me when someone mentions me.', true),
      rect({ name: 'Divider', w: 'fill', h: 1, fill: C.border }),
      settingRow('Weekly report', "A digest of your team's progress.", false),
    ]),
    frame({ name: 'Digest field', layout: 'V', x: 64, y: 412, w: 400, gap: 8 }, [
      T('Digest label', 'Send digests to', 14, 20, 500, C.text),
      input('Digest input', 'team@atlas.dev', C.text),
      T('Digest help', 'We send one email a day at most.', 12, 16, 400, C.subtle),
    ]),
    frame({ name: 'Actions', layout: 'H', x: 632, y: 560, w: 264, gap: 8, justify: 'end' }, [button('Cancel button', 'Cancel', false, 'hug'), button('Save button', 'Save changes', true, 'hug')]),
  ]);
}

export const SCREENS = { 'sign-in': signIn, pricing, settings };
