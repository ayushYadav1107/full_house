package dev.rehearsal;

import java.sql.SQLException;
import java.util.List;

import org.postgresql.core.NativeQuery;
import org.postgresql.core.Parser;
import org.postgresql.util.PSQLException;

final class Sql {

	private Sql() {
	}

	/** Uses the driver's own parser, so semicolons inside strings, comments and function bodies are left alone. */
	static List<String> split(String script) {
		try {
			return Parser.parseJdbcSql(script, true, false, true, false, false).stream()
				.map((NativeQuery query) -> query.nativeSql.strip())
				.filter(sql -> !sql.isEmpty())
				.toList();
		}
		catch (SQLException ex) {
			throw new RehearsalException("Could not read the SQL: " + message(ex));
		}
	}

	/** Replaces {@code :name}, but not the {@code ::name} of a cast. */
	static String fill(String sql, String name, long value) {
		return sql.replaceAll("(?<!:):" + name + "\\b", Long.toString(value));
	}

	static String message(SQLException ex) {
		return ex instanceof PSQLException e && e.getServerErrorMessage() != null
				? e.getServerErrorMessage().getMessage() : ex.getMessage();
	}
}
