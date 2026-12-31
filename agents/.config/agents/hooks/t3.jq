def obj: if type == "object" then . else {} end;
def str: if type == "string" then . else "" end;

def tool_call($mode):
	obj |
	if $mode == "agy-pretool" then
		(.toolCall | obj) | (.name | str) as $n | (.args | obj) as $a |
		{name: $n, args: $a, cmd: (if $n == "run_command" then ($a.CommandLine | str) else null end)}
	elif $mode == "pretool" then
		(.tool_name | str) as $n | (.tool_input | obj) as $a |
		{name: $n, args: $a, cmd: (if $n == "Bash" then ($a.command | str) else null end)}
	else
		error("unknown mode: \($mode)")
	end;

def t3_tool:
	if .name == "call_mcp_tool" then
		if (.args.ServerName | str | test("^t3[-_]code$")) then
			{name: (.args.ToolName | str), args: (.args.Arguments | obj)}
		else {name: "", args: {}} end
	elif (.name | test("^mcp_+t3[-_]code_+")) then
		{name: (.name | sub("^mcp_+t3[-_]code_+"; "")), args: .args}
	else {name: "", args: {}} end
	| if .name == "tool_call" then {name: (.args.name | str), args: (.args.arguments | obj)} else . end;
