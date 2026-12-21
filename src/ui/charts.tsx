import React, { useState } from 'react';
import { View } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { Text } from 'react-native-paper';
import { colors } from './theme';

/** Small dependency-free bar chart (grouped series, negative values supported) built on react-native-svg. */
export interface BarSeries { name: string; color: string; values: number[] }

export function BarChart({ labels, series, height = 150, format = (v: number) => String(Math.round(v)) }: {
  labels: string[]; series: BarSeries[]; height?: number; format?: (v: number) => string;
}) {
  const [w, setW] = useState(0);
  const all = series.flatMap((s) => s.values);
  const max = Math.max(0, ...all);
  const min = Math.min(0, ...all);
  const span = max - min || 1;
  const padTop = 14; const padBottom = 18;
  const plotH = height - padTop - padBottom;
  const y = (v: number) => padTop + ((max - v) / span) * plotH;
  const zero = y(0);
  const n = Math.max(labels.length, 1);
  const slot = w / n;
  const groupW = Math.min(slot * 0.8, 36 * series.length);
  const barW = groupW / series.length;
  const every = Math.ceil(n / Math.max(Math.floor(w / 42), 1));
  const empty = all.every((v) => v === 0);

  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ width: '100%' }}>
      {w > 0 ? (
        <Svg width={w} height={height}>
          <Line x1={0} x2={w} y1={zero} y2={zero} stroke={colors.border} strokeWidth={1} />
          {labels.map((l, i) => {
            const x0 = i * slot + (slot - groupW) / 2;
            return (
              <React.Fragment key={`${l}-${i}`}>
                {series.map((s, k) => {
                  const v = s.values[i] ?? 0;
                  const top = Math.min(y(v), zero);
                  const h = Math.max(Math.abs(y(v) - zero), v === 0 ? 0 : 1);
                  return <Rect key={s.name} x={x0 + k * barW + 1} y={top} width={Math.max(barW - 2, 1)} height={h} rx={2} fill={s.color} />;
                })}
                {i % every === 0 ? <SvgText x={i * slot + slot / 2} y={height - 4} fontSize={9} fill={colors.muted} textAnchor="middle">{l}</SvgText> : null}
              </React.Fragment>
            );
          })}
          <SvgText x={0} y={10} fontSize={9} fill={colors.muted}>{empty ? '' : format(max)}</SvgText>
        </Svg>
      ) : <View style={{ height }} />}
      {series.length > 1 ? (
        <View style={{ flexDirection: 'row', gap: 12, marginTop: 2 }}>
          {series.map((s) => (
            <View key={s.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: s.color }} />
              <Text style={{ fontSize: 11, color: colors.muted }}>{s.name}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {empty ? <Text style={{ textAlign: 'center', color: colors.muted, fontSize: 12, marginTop: 4 }}>No data in this period yet</Text> : null}
    </View>
  );
}
