import React, { useEffect, useRef } from "react";
import * as echarts from "echarts";

interface LakeChartProps {
  option: echarts.EChartsCoreOption;
  height?: number;
  group?: string;
  ariaLabel: string;
  onClickIndex?: (index: number) => void;
}

export const LakeChart: React.FC<LakeChartProps> = ({
  option,
  height = 220,
  group,
  ariaLabel,
  onClickIndex,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const clickCbRef = useRef(onClickIndex);
  clickCbRef.current = onClickIndex;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = echarts.init(el, undefined, { renderer: "canvas" });
    chartRef.current = chart;
    if (group) {
      chart.group = group;
      echarts.connect(group);
    }

    chart.on("click", (params) => {
      if (clickCbRef.current && typeof params.dataIndex === "number") {
        clickCbRef.current(params.dataIndex);
      }
    });

    const ro = new ResizeObserver(() => {
      chart.resize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, [group]);

  useEffect(() => {
    chartRef.current?.setOption(option, { notMerge: true, lazyUpdate: false });
  }, [option]);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={ariaLabel}
      style={{ width: "100%", height: `${height}px` }}
    />
  );
};
