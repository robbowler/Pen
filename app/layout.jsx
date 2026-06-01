import './globals.css';

export const metadata = {
  title: 'Pension Tracker',
  description: 'A personal pension dashboard powered by your live spreadsheet.'
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
