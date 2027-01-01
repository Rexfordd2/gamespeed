import { LandingContent } from '../../content/landingContent';
import { useTheme } from '../../context/ThemeContext';

interface LandingSocialProofProps {
  content: LandingContent['socialProof'];
}

export const LandingSocialProof = ({ content }: LandingSocialProofProps) => {
  const { theme } = useTheme();

  return (
    <section className="rounded-3xl border p-5 sm:p-6" style={{
      borderColor: `${theme.targetColor}3c`,
      backgroundColor: 'rgba(5, 12, 18, 0.78)',
    }}>
      <h2 className="text-xl font-bold sm:text-2xl" style={{ color: theme.textColor }}>
        {content.heading}
      </h2>
      <p className="mt-2 text-sm leading-relaxed sm:text-base" style={{ color: theme.textColor, opacity: 0.82 }}>
        {content.benchmarkFraming}
      </p>
    </section>
  );
};
