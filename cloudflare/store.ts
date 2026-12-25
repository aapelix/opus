const AT_ONCE = 6;
const PER_ALARM = 300;

export class Store {
	storage: DurableObjectStorage;
	assets: Fetcher;
	root: string;
	version: string;
	sql: SqlStorage;
	current: boolean;
	syncing?: Promise<void>;

	constructor(storage: DurableObjectStorage, assets: Fetcher, root: string, version: string) {
		this.storage = storage;
		this.assets = assets;
		this.root = root;
		this.version = version;
		this.sql = storage.sql;
		this.sql.exec("CREATE TABLE IF NOT EXISTS files (name TEXT PRIMARY KEY, hash TEXT NOT NULL, body BLOB)");
		this.sql.exec("CREATE INDEX IF NOT EXISTS todo ON files (name) WHERE body IS NULL");
		this.sql.exec("CREATE TABLE IF NOT EXISTS synced (version TEXT NOT NULL)");
		this.current = this.sql.exec("SELECT version FROM synced").toArray()[0]?.version === version;
	}

	async fetch(name: string) {
		const response = await this.assets.fetch(`https://assets/${this.root}${name}`);
		if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
		return response;
	}

	sync() {
		this.syncing ??= this.compare().finally(() => (this.syncing = undefined));
		return this.syncing;
	}

	async compare() {
		const manifest = await (await this.fetch("manifest")).text();
		this.storage.transactionSync(() => {
			this.sql.exec("DELETE FROM files WHERE name NOT IN (SELECT key FROM json_each(?))", manifest);
			this.sql.exec(
				`INSERT INTO files (name, hash) SELECT key, value FROM json_each(?) WHERE true
				ON CONFLICT (name) DO UPDATE SET hash = excluded.hash, body = NULL WHERE hash <> excluded.hash`,
				manifest
			);
			this.sql.exec("DELETE FROM synced");
			this.sql.exec("INSERT INTO synced VALUES (?)", this.version);
		});
		this.current = true;
	}

	peek(name: string): ArrayBuffer | undefined {
		if (!this.current) return;
		return this.sql.exec<{ body: ArrayBuffer | null }>("SELECT body FROM files WHERE name = ?", name).toArray()[0]?.body ?? undefined;
	}

	async load(name: string) {
		const body = await (await this.fetch(name)).arrayBuffer();
		this.sql.exec("UPDATE files SET body = ? WHERE name = ?", body, name);
		return body;
	}

	async get(name: string) {
		if (!this.current) await this.sync();
		return this.peek(name) ?? this.load(name);
	}

	async fill() {
		if (!this.current) await this.sync();
		const names = this.sql.exec<{ name: string }>("SELECT name FROM files WHERE body IS NULL LIMIT ?", PER_ALARM).toArray();
		await this.each(names, ({ name }) => this.load(name));
		return this.sql.exec("SELECT 1 FROM files WHERE body IS NULL LIMIT 1").toArray().length === 0;
	}

	async each<T>(items: T[], f: (item: T) => unknown) {
		const left = items.values();
		await Promise.all(
			Array.from({ length: AT_ONCE }, async () => {
				for (const item of left) await f(item);
			})
		);
	}
}
