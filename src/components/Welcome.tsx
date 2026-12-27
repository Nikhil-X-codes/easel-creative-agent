const STARTERS = [
  { title: "Product photo", text: "A studio photo of a matte blue ceramic mug on pale stone, with soft morning light" },
  { title: "Short video", text: "A 5-second vertical video of ocean waves rolling over black sand at sunset" },
  { title: "Event poster", text: "A poster for a jazz night at a small café, Friday 8 pm. Ask me about the style first" },
  { title: "Edit my photo", text: "Replace the background of my photo with a clean light grey studio backdrop" },
];

export function Welcome({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="welcome">
      <h1>What do you want to make?</h1>
      <p>Describe an image or video in your own words. Easel picks the tools, asks if something is unclear, and you can keep changing the result.</p>
      <ul className="starters">
        {STARTERS.map((s) => (
          <li key={s.title}>
            <button onClick={() => onPick(s.text)}>
              <strong>{s.title}</strong>
              <span>{s.text}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
