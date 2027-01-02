"""Read reusable task jobs for both scheduled execution and Issue follow-up."""
import json
import subprocess

import continuous_improvement as goals


def load_yaml(source):
    try:
        import yaml
    except ModuleNotFoundError:
        # Issue jobs have no pip setup. Use the runner's standard Ruby YAML reader.
        script = "puts JSON.generate(YAML.safe_load(STDIN.read, aliases: true))"
        return json.loads(subprocess.check_output(
            ['ruby', '-ryaml', '-rjson', '-e', script], input=source, text=True))
    return yaml.safe_load(source)


def tasks(root):
    entries = []
    for path in sorted((root / '.github/workflows').glob('*.yml')):
        source = path.read_text()
        if 'automation-task.yml' not in source:
            continue
        workflow = load_yaml(source)
        for job in workflow.get('jobs', {}).values():
            if job.get('uses') != './.github/workflows/automation-task.yml':
                continue
            inputs = job.get('with', {})
            trigger = workflow.get('on', workflow.get(True, workflow.get('true', {})))
            schedule = [item['cron'] for item in trigger.get('schedule', [])]
            if inputs.get('task_id') in goals.SHARED:
                schedule = [cron for cron in schedule if f"github.event.schedule == '{cron}'" in job.get('if', '')]
            entries.append({
                'id': inputs.get('task_id'), 'title': job.get('name', workflow.get('name')),
                'prompt_source': inputs.get('prompt_source'),
                'delivery': inputs.get('delivery'),
                'schedule': schedule,
                'workflow': str(path.relative_to(root)), 'condition': job.get('if', ''),
                'manual': 'workflow_dispatch' in trigger,
            })
    return entries
