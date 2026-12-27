import { View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { useColors } from "../theme";
import { Amount, Row, T } from "./ui";

const RADIUS = 44;
const STROKE = 14;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function CategoryDonut({
  dining,
  transit,
  staysOther,
  format,
}: {
  dining: number;
  transit: number;
  staysOther: number;
  format: (amount: number) => string;
}) {
  const c = useColors();
  const total = dining + transit + staysOther;
  if (!(total > 0)) return <T color="mutedForeground">No spending yet</T>;
  let start = 0;
  // Rounding the running total, not each share, keeps the shown percentages adding up to 100.
  const segments = [
    { label: "Dining & Boba", value: dining, color: c.primary },
    { label: "Transit & Rail", value: transit, color: c.success },
    { label: "Stays, bills & other", value: staysOther, color: c.chart3 },
  ].map((segment) => {
    const from = start;
    start += (segment.value / total) * 100;
    return { ...segment, from, to: start, shown: Math.round(start) - Math.round(from) };
  });
  return (
    <View style={{ gap: 16 }}>
      <Svg
        style={{ alignSelf: "center" }}
        width={144}
        height={144}
        viewBox="0 0 120 120"
        importantForAccessibility="no"
      >
        <Circle
          cx={60}
          cy={60}
          r={RADIUS}
          fill="none"
          stroke={c.containerHigh}
          strokeWidth={STROKE}
        />
        {segments.map(({ label, color, from, to }) => {
          const length = ((to - from) / 100) * CIRCUMFERENCE;
          return length > 0 ? (
            <Circle
              key={label}
              cx={60}
              cy={60}
              r={RADIUS}
              fill="none"
              stroke={color}
              strokeWidth={STROKE}
              strokeDasharray={[length, CIRCUMFERENCE - length]}
              strokeDashoffset={(-from / 100) * CIRCUMFERENCE}
              transform="rotate(-90 60 60)"
            />
          ) : null;
        })}
      </Svg>
      <View style={{ gap: 8 }}>
        {segments.map(({ label, color, value, shown }) => (
          <View key={label} accessible>
            <Row gap={4}>
              <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color }} />
              <T style={{ flex: 1 }}>{label}</T>
              <T font="mono">{shown}%</T>
            </Row>
            <Amount size={12} color="mutedForeground" style={{ marginLeft: 16 }}>
              {format(value)}
            </Amount>
          </View>
        ))}
      </View>
    </View>
  );
}
