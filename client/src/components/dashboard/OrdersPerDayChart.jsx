import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";

// Its own file so the Dashboard can lazy-load it: recharts is most of the Dashboard's JavaScript.
const OrdersPerDayChart = ({ data, dense }) => (
  <ResponsiveContainer width="100%" height="100%">
    <BarChart data={data}>
      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
      <XAxis dataKey="day" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} interval={dense ? 4 : 0} />
      <YAxis tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} width={36} />
      <Tooltip
        contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px", fontSize: "13px" }}
      />
      <Bar dataKey="orders" fill="hsl(var(--primary))" radius={[6, 6, 0, 0]} />
    </BarChart>
  </ResponsiveContainer>
);

export default OrdersPerDayChart;
