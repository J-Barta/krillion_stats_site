
cd /home/ubuntu/krillion_stats_site/ || exit

git pull

python3 krillion_history.py --output-dir public/data/

hour=$(date '+%H')
minute=$(date '+%M')

if { [ "$hour" = "00" ] || [ "$hour" = "12" ]; } && [ "$minute" -lt 15 ]; then
	git add .

	if ! git diff-index --quiet HEAD --; then
		git commit -m "Pull Data: $(date '+%Y-%m-%d %H:%M:%S')"
		git push
	fi
fi
