const defaults = {
  url: "http://127.0.0.1:8787",
  item: "Demo 限量模型",
  start: 1000,
  increment: 100,
  duration: 60,
  bidders: 12,
  draw: false,
  same: false,
};

function parseArgs(argv) {
  const result = { ...defaults };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const [rawKey, inlineValue] = token.slice(2).split("=");
    const key = rawKey.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    const value = inlineValue ?? argv[++index];
    if (key in result) {
      result[key] =
        typeof defaults[key] === "boolean" ? String(value) !== "false" : value;
    }
  }
  return result;
}

const options = parseArgs(process.argv.slice(2));

async function request(path, body) {
  const response = await fetch(`${options.url}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return response.json();
}

function shuffle(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const target = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[target]] = [copy[target], copy[index]];
  }
  return copy;
}

async function main() {
  const bidderCount = Math.max(1, Number(options.bidders) || 1);
  const start = Number(options.start);
  const increment = Number(options.increment);

  console.log(`目標:${options.url}  品項:${options.item}  人數:${bidderCount}`);
  const configured = await request("/api/configure", {
    itemName: options.item,
    startingPrice: start,
    minIncrement: increment,
    durationSeconds: Number(options.duration),
  });
  if (!configured.ok) throw new Error(configured.message ?? "設定失敗");

  const started = await request("/api/start", {});
  if (!started.ok) throw new Error(started.message ?? "開始失敗");
  console.log(`競拍開始，結束時間 ${new Date(started.state.endsAt).toLocaleTimeString()}`);

  const amounts = shuffle(
    Array.from({ length: bidderCount }, (_, index) => start + increment * (index + 1)),
  );
  const attempts = Array.from({ length: bidderCount }, (_, index) => ({
    nickname: `搶標者${index + 1}`,
    amount: options.same ? start + increment : amounts[index],
  }));

  const results = await Promise.all(
    attempts.map(async (attempt) => {
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 250));
      const result = await request("/api/bid", attempt);
      return { ...attempt, ...result };
    }),
  );

  for (const result of results) {
    const status = result.ok ? "成功" : `失敗 (${result.reason ?? result.message})`;
    console.log(`${result.nickname.padEnd(8)} ${String(result.amount).padStart(8)}  ${status}`);
  }

  const state = (await request("/api/state")).state;
  console.log(`\n最高價:${state.currentPrice}  領先者:${state.leader ?? "--"}  出價筆數:${state.bids.length}  延長:${state.extensions}`);

  if (options.draw) {
    const draw = await request("/api/draw", {});
    console.log(draw.ok ? `中獎者:${draw.draw.winner}` : `開獎失敗:${draw.message}`);
  }
}

main().catch((error) => {
  console.error(`模擬失敗: ${error.message}`);
  process.exitCode = 1;
});
