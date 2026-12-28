package dev.rehearsal;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;

final class Schema {

	// Constraints of type n only repeat "not null", which the columns already say, unless they are not validated.
	private static final String DESCRIBE = """
			with mine as (select oid from pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema')
			select 'column ' || c.oid::regclass || '.' || quote_ident(a.attname) || ' ' || format_type(a.atttypid, a.atttypmod)
					|| case when a.attnotnull then ' not null' else '' end
					|| case when a.attidentity <> '' then ' identity' when a.attgenerated <> '' then ' generated' else '' end
					|| coalesce(' default ' || pg_get_expr(d.adbin, d.adrelid), '')
				from pg_class c join pg_attribute a on a.attrelid = c.oid
				left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
				where c.relnamespace in (table mine) and c.relkind in ('r', 'p', 'f', 'v', 'm') and a.attnum > 0 and not a.attisdropped
			union all
			select 'view ' || oid::regclass || ' ' || pg_get_viewdef(oid)
				from pg_class where relnamespace in (table mine) and relkind in ('v', 'm')
			union all
			select 'sequence ' || oid::regclass from pg_class where relnamespace in (table mine) and relkind = 'S'
			union all
			select pg_get_indexdef(i.indexrelid) || case when i.indisvalid then '' else ' (invalid)' end
				from pg_index i join pg_class c on c.oid = i.indexrelid where c.relnamespace in (table mine)
			union all
			select 'constraint ' || quote_ident(conname) || ' on ' || conrelid::regclass || ' ' || pg_get_constraintdef(oid)
				from pg_constraint
				where connamespace in (table mine) and conrelid <> 0 and (contype <> 'n' or not convalidated)
			union all
			select pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid = t.tgrelid
				where c.relnamespace in (table mine) and not t.tgisinternal
			union all
			select 'function ' || oid::regprocedure from pg_proc where pronamespace in (table mine)
			union all
			select 'enum ' || enumtypid::regtype || ' ' || string_agg(enumlabel, ', ' order by enumsortorder)
				from pg_enum group by enumtypid""";

	private static final String TABLES = """
			select c.oid::regclass::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
			where c.relkind = 'r' and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'""";

	private Schema() {
	}

	/** One line per column, index, constraint and so on. Two changes that did the same give the same lines. */
	static List<String> describe(Connection connection) throws SQLException {
		List<String> lines = new ArrayList<>();
		try (Statement statement = connection.createStatement(); ResultSet rows = statement.executeQuery(DESCRIBE)) {
			while (rows.next()) {
				lines.add(rows.getString(1));
			}
		}
		return lines.stream().sorted().toList();
	}

	/** One line per table with its number of rows and a checksum of their values. The order of rows and columns is ignored. */
	static List<String> describeData(Connection connection) throws SQLException {
		List<String> tables = new ArrayList<>();
		List<String> lines = new ArrayList<>();
		try (Statement statement = connection.createStatement()) {
			try (ResultSet rows = statement.executeQuery(TABLES)) {
				while (rows.next()) {
					tables.add(rows.getString(1)); // already quoted where needed
				}
			}
			for (String table : tables) {
				try (ResultSet row = statement.executeQuery(
						"select count(*), coalesce(sum(hashtextextended(to_jsonb(t)::text, 0)), 0) from " + table + " t")) {
					row.next();
					lines.add("data in %s: %d rows, checksum %x".formatted(table, row.getLong(1), row.getBigDecimal(2).toBigInteger()));
				}
			}
		}
		return lines.stream().sorted().toList();
	}
}
