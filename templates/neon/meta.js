// Neon Megacity — template descriptor (no imports; loaded by the editor UI).
export default {
  id: 'neon',
  name: 'Neon Megacity',
  tagline: 'Hijack every screen in a rain-soaked future city to say it.',
  accent: '#ff2bd6',
  background: '#04030c',
  slides: [
    {
      label: 'The interruption',
      hint: 'Seize the city’s attention. Short and loud.',
      default: 'ATTENTION, CITIZENS',
      maxLength: 32,
    },
    {
      label: 'The stakes',
      hint: 'Why this is the most important broadcast in history.',
      default: 'Every screen in the city has been seized for this message',
      maxLength: 80,
    },
    {
      label: 'The build-up',
      hint: 'Stall for drama. Cite absurd effort or evidence.',
      default: 'After 4,000 simulations, only one answer remains',
      maxLength: 70,
    },
    {
      label: 'The suggestion',
      hint: 'The actual idea. The more mundane, the better.',
      default: 'We should get ramen tonight',
      maxLength: 60,
    },
    {
      label: 'The fine print',
      hint: 'When, where, who pays — shown on a departure board.',
      default: '7pm. The place with the good gyoza. I’m buying.',
      maxLength: 90,
    },
    {
      label: 'The thunderclap',
      hint: 'Two or three words, written in the sky by a drone swarm.',
      default: 'NO EXCUSES',
      maxLength: 24,
    },
    {
      label: 'The ask',
      hint: 'Pop the question. Your name signs it.',
      default: 'So… are you in?',
      maxLength: 48,
    },
  ],
};
