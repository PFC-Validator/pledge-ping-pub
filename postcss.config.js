// Match the specificity of html[data-theme] in src/styles/tokens.css for the
// document theme. Keep the original rules for themes on individual elements.
const raiseThemeSpecificity = () => ({
  postcssPlugin: 'raise-theme-specificity',
  OnceExit(root) {
    const clones = [];
    root.walkRules((rule) => {
      if (rule.__themeSpecificityRaised) return;
      const targets = rule.selectors.filter((s) => /^\[data-theme=/.test(s.trim()));
      if (!targets.length) return;
      const clone = rule.clone({ selectors: targets.map((s) => `html${s.trim()}`) });
      clone.__themeSpecificityRaised = true;
      clones.push([rule, clone]);
    });
    clones.forEach(([rule, clone]) => rule.after(clone));
  },
});
raiseThemeSpecificity.postcss = true;

module.exports = {
  plugins: [require('tailwindcss'), raiseThemeSpecificity(), require('autoprefixer')],
};
